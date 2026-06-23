import { randomUUID } from "node:crypto";

export function id(prefix) {
  return `${prefix}-${randomUUID()}`;
}

export function nowSeconds() {
  return Math.floor(Date.now() / 1000);
}
