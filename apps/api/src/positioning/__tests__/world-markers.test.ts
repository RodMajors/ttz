import { positioningWorldMarkerDefinitions } from "@ttz/contracts/positioning";
import { afterEach, describe, expect, it } from "vitest";
import { assetUrl } from "../../common/asset-url";

const originalBase = process.env.ASSET_BASE_URL;

afterEach(() => {
  if (originalBase === undefined) delete process.env.ASSET_BASE_URL;
  else process.env.ASSET_BASE_URL = originalBase;
});

describe("固定团队光柱素材", () => {
  it("按游戏 FileDataID 顺序构造大小写一致的 COS 图标 URL", () => {
    process.env.ASSET_BASE_URL = "https://assets.example.test/";

    expect(positioningWorldMarkerDefinitions).toHaveLength(8);
    for (const marker of positioningWorldMarkerDefinitions) {
      expect(marker.fileDataId).toBe(137000 + marker.number);
      expect(marker.sourcePath).toBe(`Interface/TargetingFrame/UI-RaidTargetingIcon_${marker.number}.blp`);
      expect(assetUrl(marker.cosObjectKey)).toBe(`https://assets.example.test/${marker.cosObjectKey}`);
    }
    expect(positioningWorldMarkerDefinitions[2].cosObjectKey).toBe(
      "Interface/TARGETINGFRAME/UI-RAIDTARGETINGICON_3.png",
    );
  });
});
