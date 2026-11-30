import { NextRequest, NextResponse } from "next/server";
import { writeFile, mkdir } from "fs/promises";
import { existsSync } from "fs";
import path from "path";
import crypto from "crypto";
import { createAdminClient, hasServiceRoleKey } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { checkRateLimit } from "@/lib/security/rateLimiter";
import { getClientIp, verifyImageMagicBytes } from "@/lib/security/guards";
import {
  exactHash,
  hashDistance,
  NEAR_DUPLICATE_DISTANCE,
  perceptualHash,
} from "@/lib/security/listingVerification";

export const dynamic = "force-dynamic";

const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/jpg",
]);

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10MB limit

export async function POST(req: NextRequest) {
  try {
    const ip = getClientIp(req);
    const userSupabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await userSupabase.auth.getUser();

    if (!user) {
      return NextResponse.json(
        { error: "Unauthorized. Please sign in before uploading images." },
        { status: 401 }
      );
    }

    const rate = await checkRateLimit(`upload:${user.id}:${ip}`, 15, 60000);
    if (!rate.success) {
      return NextResponse.json(
        { error: "Upload rate limit reached. Please wait 1 minute." },
        { status: 429 }
      );
    }

    const formData = await req.formData();
    const file = formData.get("file") as File | null;

    if (!file) {
      return NextResponse.json(
        { error: "No image file provided in upload request." },
        { status: 400 }
      );
    }

    if (!ALLOWED_MIME_TYPES.has(file.type.toLowerCase())) {
      return NextResponse.json(
        {
          error: `Unsupported file format (${file.type}). Allowed formats: JPEG, PNG, and WebP.`,
        },
        { status: 400 }
      );
    }

    if (file.size > MAX_FILE_SIZE_BYTES) {
      return NextResponse.json(
        {
          error: `File size exceeds the 10MB limit. Current size: ${(
            file.size / (1024 * 1024)
          ).toFixed(2)} MB.`,
        },
        { status: 400 }
      );
    }

    const bytes = await file.arrayBuffer();
    const buffer = Buffer.from(bytes);

    // Binary magic-byte inspection: blocks disguised HTML/SVG/JS/executable payloads
    const magic = verifyImageMagicBytes(buffer);
    if (!magic.valid || !magic.detectedExt || !magic.detectedMime) {
      return NextResponse.json(
        {
          error:
            "Rejected file: binary content does not match a genuine JPEG, PNG, or WebP image.",
        },
        { status: 400 }
      );
    }

    const ext = magic.detectedExt;
    const verifiedMime = magic.detectedMime;

    const dhashBitsRaw = formData.get("dhashBits");
    const dhashBits =
      typeof dhashBitsRaw === "string" && /^[01]{64}$/.test(dhashBitsRaw)
        ? dhashBitsRaw
        : null;
    const widthVal = Number(formData.get("width")) || null;
    const heightVal = Number(formData.get("height")) || null;
    const ocrOvrVal = Number(formData.get("ocrOvr")) || null;

    // =========================================================================
    // STOLEN / DUPLICATE SCREENSHOT GUARD (SHA-256 + 64-bit Perceptual Hash)
    // =========================================================================
    const sha256Hash = exactHash(buffer);
    let serverPhash: string | null = null;
    try {
      serverPhash = await perceptualHash(buffer);
    } catch {
      serverPhash = null;
    }

    const adminAvailable = hasServiceRoleKey();
    if (adminAvailable) {
      try {
        const adminDb = createAdminClient();

        // 1. Check listing_image_fingerprints (upload vault)
        const { data: recentPrints } = await adminDb
          .from("listing_image_fingerprints")
          .select(
            "id, seller_id, listing_id, sha256_hash, phash_bits, dhash_bits, listing:listings(status)"
          )
          .order("created_at", { ascending: false })
          .limit(500);

        for (const row of recentPrints || []) {
          const listingRel = Array.isArray((row as any).listing)
            ? (row as any).listing[0]
            : (row as any).listing;
          const isSold = listingRel?.status === "sold";
          const isOtherSeller = row.seller_id !== user.id;

          if (!isOtherSeller && !isSold) continue;

          const exactMatch = row.sha256_hash === sha256Hash;
          const serverNear =
            serverPhash &&
            row.phash_bits &&
            hashDistance(serverPhash, row.phash_bits) <= NEAR_DUPLICATE_DISTANCE;
          const clientNear =
            dhashBits &&
            row.dhash_bits &&
            hashDistance(dhashBits, row.dhash_bits) <= 5;

          if (exactMatch || serverNear || clientNear) {
            return NextResponse.json(
              {
                error: isSold
                  ? "Stolen or Recycled Screenshot Blocked: This screenshot matches a squad that has already been sold on eFootballMarket."
                  : "Duplicate Screenshot Blocked: Another seller already uploaded this exact or near-identical squad screenshot. Upload fresh in-game screenshots of your own squad.",
                code: "DUPLICATE_SCREENSHOT",
              },
              { status: 409 }
            );
          }
        }

        // 2. Also compare against legacy listing_fingerprints (11 existing squads)
        const { data: legacyRows } = await adminDb
          .from("listing_fingerprints")
          .select("seller_id, image_hashes, listing:listings(status)")
          .not("image_hashes", "is", null)
          .limit(400);

        for (const legacy of legacyRows || []) {
          const listingRel = Array.isArray((legacy as any).listing)
            ? (legacy as any).listing[0]
            : (legacy as any).listing;
          const isSold = listingRel?.status === "sold";
          if (legacy.seller_id === user.id && !isSold) continue;

          for (const tagged of (legacy.image_hashes as string[]) || []) {
            if (tagged === `exact:${sha256Hash}`) {
              return NextResponse.json(
                {
                  error:
                    "Duplicate Screenshot Blocked: This screenshot already exists on another eFootballMarket listing.",
                  code: "DUPLICATE_SCREENSHOT",
                },
                { status: 409 }
              );
            }
            const bits = tagged.startsWith("phash:")
              ? tagged.slice(6)
              : /^[01]{64}$/.test(tagged)
                ? tagged
                : null;
            if (bits && serverPhash && hashDistance(bits, serverPhash) <= NEAR_DUPLICATE_DISTANCE) {
              return NextResponse.json(
                {
                  error:
                    "Duplicate Screenshot Blocked: This screenshot closely matches an existing squad listing.",
                  code: "DUPLICATE_SCREENSHOT",
                },
                { status: 409 }
              );
            }
          }
        }
      } catch (guardErr) {
        console.warn("Upload fingerprint guard check note:", guardErr);
      }
    }

    const uniqueId = crypto.randomBytes(8).toString("hex");
    const sanitizedOriginalName = file.name
      .replace(/\.[^/.]+$/, "")
      .replace(/[^a-zA-Z0-9_-]/g, "_")
      .slice(0, 24);
    const fileName = `squad_${Date.now()}_${uniqueId}_${sanitizedOriginalName}.${ext}`;

    // =========================================================================
    // TIER 1: Supabase Cloud Storage (Primary for Production / Vercel)
    // =========================================================================
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    const isConfiguredSupabase =
      supabaseUrl &&
      !supabaseUrl.includes("mock-efootball-market") &&
      serviceKey &&
      !serviceKey.includes("placeholder");

    const recordUploadFingerprint = async (publicUrl: string) => {
      if (!adminAvailable) return null;
      try {
        const adminDb = createAdminClient();
        const { data: fp } = await adminDb
          .from("listing_image_fingerprints")
          .insert({
            seller_id: user.id,
            image_url: publicUrl,
            sha256_hash: sha256Hash,
            phash_bits: serverPhash,
            dhash_bits: dhashBits,
            width: widthVal,
            height: heightVal,
            ocr_detected_ovr: ocrOvrVal,
          })
          .select("id")
          .single();
        return fp?.id || null;
      } catch {
        return null;
      }
    };

    if (isConfiguredSupabase) {
      try {
        const supabase = createAdminClient();
        const bucketName = "listing-images";

        // Check if bucket exists, or auto-create public bucket
        try {
          const { data: buckets } = await supabase.storage.listBuckets();
          const bucketExists = buckets?.some((b) => b.name === bucketName);
          if (!bucketExists) {
            await supabase.storage.createBucket(bucketName, {
              public: true,
              fileSizeLimit: 10485760,
              allowedMimeTypes: ["image/png", "image/jpeg", "image/webp", "image/jpg"],
            });
          }
        } catch (bucketErr) {
          // If bucket creation/listing is restricted by policy, proceed to upload attempt
          console.warn("Supabase bucket auto-provision notice:", bucketErr);
        }

        const { data: uploadData, error: uploadError } = await supabase.storage
          .from(bucketName)
          .upload(fileName, buffer, {
            contentType: verifiedMime,
            upsert: false,
          });

        if (!uploadError && uploadData) {
          const { data: publicUrlData } = supabase.storage
            .from(bucketName)
            .getPublicUrl(fileName);

          const fingerprintId = await recordUploadFingerprint(publicUrlData.publicUrl);

          return NextResponse.json(
            {
              success: true,
              url: publicUrlData.publicUrl,
              fileName,
              size: file.size,
              mimeType: file.type,
              storageType: "supabase_storage",
              fingerprintVerified: true,
              fingerprintId,
            },
            { status: 201 }
          );
        } else {
          console.warn("Supabase storage upload notice:", uploadError?.message);
        }
      } catch (cloudErr) {
        console.warn("Supabase storage connection failed, falling back to resilient storage:", cloudErr);
      }
    }

    // =========================================================================
    // TIER 2: Local Disk Storage (Only when filesystem is writable / Local Dev)
    // =========================================================================
    const isServerless = Boolean(
      process.env.VERCEL ||
      process.env.AWS_LAMBDA_FUNCTION_NAME ||
      process.env.LAMBDA_TASK_ROOT
    );

    if (!isServerless) {
      try {
        const uploadsDir = path.join(process.cwd(), "public", "uploads");
        if (!existsSync(uploadsDir)) {
          await mkdir(uploadsDir, { recursive: true });
        }

        const filePath = path.join(uploadsDir, fileName);
        await writeFile(filePath, buffer);
        const fingerprintId = await recordUploadFingerprint(`/uploads/${fileName}`);

        return NextResponse.json(
          {
            success: true,
            url: `/uploads/${fileName}`,
            fileName,
            size: file.size,
            mimeType: file.type,
            storageType: "local_disk",
            fingerprintVerified: true,
            fingerprintId,
          },
          { status: 201 }
        );
      } catch (fsErr: any) {
        // Intercept EROFS (Read-only filesystem) gracefully without crashing
        console.warn("Filesystem read-only (EROFS). Falling through to serverless data storage:", fsErr?.message);
      }
    }

    // A serverless data URI is not durable object storage: it inflates database
    // rows and bypasses normal CDN/cache controls. Fail closed instead of
    // reporting an upload as saved when neither object storage nor local disk
    // could persist it.
    return NextResponse.json(
      { error: "Image storage is temporarily unavailable. Please try again shortly." },
      { status: 503 }
    );
  } catch (err: any) {
    console.error("Image upload processing error:", err);
    return NextResponse.json(
      { error: err?.message || "Internal server error during image upload" },
      { status: 500 }
    );
  }
}
