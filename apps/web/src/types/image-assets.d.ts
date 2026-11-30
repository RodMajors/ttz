/**
 * TypeScript declarations for imported raster assets.
 * Keep these in source control so typechecking works before Next.js generates
 * its local `next-env.d.ts` file.
 */
declare module "*.png" {
  const image: import("next/image").StaticImageData;
  export default image;
}
