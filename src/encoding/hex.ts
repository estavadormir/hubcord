export const fromHex = (hex: string) =>
  Uint8Array.from(hex.match(/.{1,2}/g) ?? [], (byte) => Number.parseInt(byte, 16));
