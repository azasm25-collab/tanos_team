export async function catalogImage(entry: FormDataEntryValue | null) {
  if (!(entry instanceof File) || !entry.size) return undefined;
  if (entry.size > 8 * 1024 * 1024) throw new Error("Choose an image smaller than 8 MB.");
  if (!["image/jpeg","image/png","image/webp"].includes(entry.type)) throw new Error("Choose a JPEG, PNG or WebP image.");
  const image = await createImageBitmap(entry);
  try {
    const scale = Math.min(1, 480 / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Image processing is unavailable.");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const encoded = [0.82,0.62,0.42,0.24].map(quality => canvas.toDataURL("image/webp", quality))
      .find(value => value.startsWith("data:image/webp;base64,") && value.length <= 48000);
    if (!encoded) throw new Error("Choose a smaller or simpler image.");
    return encoded;
  } finally { image.close(); }
}
