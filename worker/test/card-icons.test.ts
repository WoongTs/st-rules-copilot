import { expect, it } from "vitest";
import { cardIconUrl, ICON_ORIGIN } from "../src/card-icons";
import { cardIcons } from "../src/mcp-beta/source";
import { CATEGORY_ICON_KEYS } from "../../frontend/src/editor/device-icons";
import { applyCardIcons } from "../../frontend/src/mcp-app/result";
import type { PreviewDevice } from "../src/mcp-beta/contract";

it("maps the reviewed catalog to fixed public PNGs and never interpolates device input", () => {
  for (const key of Object.values(CATEGORY_ICON_KEYS)) {
    const url = new URL(cardIconUrl(key)!);
    expect(url.origin).toBe(ICON_ORIGIN);
    expect(url.pathname).toMatch(/^\/assets\/icons\/published\/([a-z0-9_-]+)\/\1-universal-color-light@1x\.png$/);
    expect(url.search + url.hash + url.username + url.password).toBe("");
  }
  for (const key of ["oneui/arbitrary", "oneui/oic.d.refrigerator?x=1", "constructor", "__proto__", 1, null,
    "https://app-asset.samsungiotcloud.com/unreviewed.png", "../../private", ["oneui/oic.d.light"]]) {
    expect(cardIconUrl(key)).toBeUndefined();
  }
});

it("selects main for an Other subcomponent before pruning and never resolves via the label", () => {
  const rows: PreviewDevice[] = [{ deviceId: "d", label: "SoundBar", components: [{ componentId: "icemaker", capabilities: ["switch"] }] }];
  const inventory = [{ ...rows[0], capabilities: ["switch"], components: [
    { componentId: "main", category: "Refrigerator", capabilities: [] },
    { componentId: "icemaker", category: "Other", capabilities: ["switch"] }
  ] }];
  const result = cardIcons(rows, inventory);
  expect(result).toEqual([[0, 0, "oneui/oic.d.refrigerator"]]);
  expect(cardIcons(rows, [{ ...inventory[0], components: [] }])).toEqual([]);
  applyCardIcons(rows, { "rules-copilot/device-icons": [null, [0, 0, "oneui/private"], [0, 12, "oneui/oic.d.refrigerator"]] });
  expect(rows[0].components?.[0].iconKey).toBeUndefined();
  applyCardIcons(rows, { "rules-copilot/device-icons": result });
  expect(rows[0].components?.[0].iconKey).toBe("oneui/oic.d.refrigerator");
});
