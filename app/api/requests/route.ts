import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { isSameOrigin, sessionClient, storageAdmin } from "@/lib/supabase";

const maxPhotoBytes = 3 * 1024 * 1024;
const bucket = "request-photos";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function fail(message: string, status: number) {
  return Response.json({ message }, { status });
}

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return fail("Forbidden.", 403);
  const client = await sessionClient();
  const { data: { user } } = await client.auth.getUser();
  if (!user) return fail("Sign in to submit a request.", 401);
  const membership = await client.from("memberships").select("role").eq("user_id", user.id).maybeSingle();
  if (membership.error) return fail("Could not verify your account. Try again.", 503);
  if (membership.data?.role !== "student") return fail("A pilot student account is required.", 403);

  const length = Number(request.headers.get("content-length"));
  if (length > maxPhotoBytes + 32768) return fail("Choose a photo of 3 MB or less.", 413);
  const form = await request.formData().catch(() => null);
  if (!form) return fail("The submission could not be read.", 400);

  const key = request.headers.get("idempotency-key") ?? "";
  if (!uuid.test(key)) return fail("Invalid submission identifier.", 400);
  const receipt = await client.from("maintenance_requests").select("id, submitted_at")
    .eq("student_id", user.id).eq("submission_key", key).maybeSingle();
  if (receipt.error) return fail("Could not verify the submission. Try again.", 503);
  if (receipt.data) return Response.json(receipt.data);

  const text = (name: string) => {
    const value = form.get(name);
    return typeof value === "string" ? value.trim() : "";
  };
  const room = text("room");
  const description = text("description");
  const availability = text("availability");
  const slot = Number(text("building"));
  const photo = form.get("photo");

  if (!room || room.length > 40 || !description || description.length > 3000 ||
      !availability || availability.length > 500 || ![1, 2].includes(slot)) {
    return fail("Enter a pilot building, room, description, and availability.", 400);
  }
  if (!(photo instanceof File) || !photo.size || photo.size > maxPhotoBytes) {
    return fail("Attach one photo of 3 MB or less.", 400);
  }
  const building = await client.from("pilot_buildings").select("slot").eq("slot", slot).maybeSingle();
  if (building.error) return fail("Could not verify the building. Try again.", 503);
  if (!building.data) return fail("Choose a configured pilot building.", 400);

  let image: Buffer;
  try {
    const input = sharp(Buffer.from(await photo.arrayBuffer()), { limitInputPixels: 24000000 });
    const { format } = await input.metadata();
    if (!format || !["jpeg", "png", "webp"].includes(format)) {
      return fail("Choose a JPEG, PNG, or WebP photo.", 400);
    }
    image = await input.rotate().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 82 }).toBuffer();
  } catch {
    return fail("The photo could not be decoded. Choose another image.", 400);
  }

  const admin = storageAdmin();
  const path = `${user.id}/${randomUUID()}.jpg`;
  const { error: uploadError } = await admin.storage.from(bucket).upload(path, image, { contentType: "image/jpeg" });
  if (uploadError) return fail("Could not store the photo. Try again.", 503);

  const { data, error } = await admin.rpc("submit_maintenance_request", {
    p_student: user.id, p_key: key, p_slot: slot, p_room: room,
    p_description: description, p_availability: availability, p_photo: path,
  });
  if (error || !data) {
    // A transport failure can hide a committed write. Keep the photo for reconciliation.
    return fail("Could not confirm the submission. Retry to check its receipt.", 503);
  }
  if (data.photo_path !== path) await admin.storage.from(bucket).remove([path]);
  return Response.json({ id: data.id, submitted_at: data.submitted_at }, { status: 201 });
}
