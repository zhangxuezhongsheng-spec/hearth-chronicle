/** Position an undistorted building image so its painted entrance meets its map link. */
export interface SpriteDoorAnchor {
  /** Horizontal and vertical door threshold position as a fraction of the image. */
  x: number
  y: number
  /** Width divided by height of the source image. */
  aspect: number
}
export interface SpriteBox { left: number; top: number; width: number; height: number }

export function alignSpriteToDoor(box: SpriteBox, doorX: number, doorY: number, anchor: SpriteDoorAnchor): SpriteBox {
  // Match the pre-existing object-fit: contain dimensions before translating the sprite.
  const width = Math.min(box.width, box.height * anchor.aspect)
  const height = width / anchor.aspect
  return {
    left: doorX + 0.5 - anchor.x * width,
    top: doorY + 0.8 - anchor.y * height,
    width,
    height,
  }
}
