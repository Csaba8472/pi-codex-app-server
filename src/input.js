export function inputToText(input) {
  if (typeof input === "string") return input;
  if (!Array.isArray(input)) return "";

  const parts = [];
  for (const item of input) {
    if (!item || typeof item !== "object") continue;
    if (item.type === "text" && typeof item.text === "string") {
      parts.push(item.text);
    } else if (item.type === "image" && typeof item.url === "string") {
      parts.push(`[image: ${item.url}]`);
    } else if (item.type === "localImage" && typeof item.path === "string") {
      parts.push(`[local image: ${item.path}]`);
    } else if ((item.type === "skill" || item.type === "mention") && item.name) {
      parts.push(`[@${item.name}]`);
    }
  }
  return parts.join("\n");
}

export function textToUserInput(text) {
  return [{ type: "text", text, text_elements: [] }];
}
