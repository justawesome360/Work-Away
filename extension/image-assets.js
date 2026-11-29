export function imageRecord(value) {
  return typeof value?.id === "string" && typeof value.name === "string" && value.image instanceof Blob
    ? value : null;
}

export async function prepareImage(file, largest = 2560) {
  if (file.type === "image/svg+xml" || /\.svgz?$/i.test(file.name)) {
    throw new Error("Choose a photo or a raster image such as a PNG, JPG, or WebP.");
  }
  const bitmap = await createImageBitmap(file)
    .catch(() => { throw new Error("Couldn’t open this image. Choose a different file."); });
  try {
    const scale = Math.min(1, largest / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const image = await new Promise(resolve => canvas.toBlob(resolve, "image/webp", 0.9));
    if (!image) throw new Error("Couldn’t prepare this image. Choose a different file.");
    return { id: crypto.randomUUID(), name: file.name, image };
  } finally {
    bitmap.close();
  }
}

function colorHex(channels) {
  return "#" + channels.map(channel => Math.round(channel).toString(16).padStart(2, "0")).join("");
}

export async function wallpaperPalette(image) {
  const bitmap = await createImageBitmap(image.image);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 48;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    context.drawImage(bitmap, 0, 0, 48, 48);
    const { data } = context.getImageData(0, 0, 48, 48);
    const buckets = new Map();
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128) continue;
      const color = [data[i], data[i + 1], data[i + 2]];
      const key = color.map(value => value >> 5).join("/");
      const bucket = buckets.get(key) ?? { sum: [0, 0, 0], count: 0 };
      bucket.count += 1;
      color.forEach((value, index) => { bucket.sum[index] += value; });
      buckets.set(key, bucket);
    }
    if (!buckets.size) throw new Error("The image has no visible colors.");
    const ranked = [...buckets.values()].sort((a, b) => b.count - a.count)
      .map(bucket => bucket.sum.map(sum => sum / bucket.count));
    const chosen = [];
    for (const color of ranked) {
      if (chosen.every(previous => Math.hypot(...color.map((value, index) => value - previous[index])) > 46)) {
        chosen.push(color);
      }
      if (chosen.length === 5) break;
    }
    const primary = chosen[0];
    while (chosen.length < 5) {
      const target = chosen.length % 2 ? 255 : 0;
      const mix = .12 + chosen.length * .10;
      chosen.push(primary.map(channel => channel * (1 - mix) + target * mix));
    }
    const [accent, accent2, active, pause, idle] = chosen.map(colorHex);
    return { accent, accent2, active, pause, idle, canvasColor: colorHex(ranked[0]), panelOutlineColor: null };
  } finally {
    bitmap.close();
  }
}
