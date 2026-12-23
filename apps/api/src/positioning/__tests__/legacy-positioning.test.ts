import { positioningDocumentSchema } from "@ttz/contracts/positioning";
import { describe, expect, it } from "vitest";
import { createPositioningDocument } from "../service/legacy-positioning";

describe("legacy positioning conversion", () => {
  it("round-trips visual styles, hidden layers and typed targeting without changing the document version", () => {
    const document = createPositioningDocument({
      schemaVersion: 1,
      width: 1000,
      height: 800,
      background: "PLAIN",
      imageUrl: null,
      shapes: [
        { id: "one", type: "circle", x: 200, y: 180, radius: 40, color: "red", fill: true },
        { id: "two", type: "arrow", points: [200, 200, 400, 300], color: "yellow", strokeWidth: 4 },
      ],
    });
    const [circle, line] = document.entities;
    if (circle.kind !== "CIRCLE" || line.kind !== "PATH") throw new Error("Unexpected fixture");
    const [a, b] = document.frames[0].states;
    document.frames[0].manualOrder = true;
    a.hidden = true;
    a.facingId = line.id;
    a.labelStyle = { font: "MONO", align: "RIGHT", shadowBlur: 4, anchor: "TOP" };
    b.pin = { targetId: circle.id, x: a.x, y: a.y };
    line.settings.startTargetId = circle.id;
    line.settings.startCap = "DOT";
    circle.settings.sweep = 180;
    circle.settings.pulse = true;
    expect(positioningDocumentSchema.parse(JSON.parse(JSON.stringify(document)))).toEqual(document);

    a.pin = { targetId: line.id, x: b.x, y: b.y };
    expect(positioningDocumentSchema.safeParse(document).error?.issues[0]?.message).toContain("循环");
    a.pin = undefined;
    line.settings.startTargetId = line.id;
    expect(positioningDocumentSchema.safeParse(document).error?.issues[0]?.message).toContain("路径端点");
  });

  it("preserves valid geometry, paths, and neutral legacy slot labels without adding player bindings", () => {
    const document = createPositioningDocument({
      schemaVersion: 1,
      width: 1000,
      height: 800,
      background: "PLAIN",
      imageUrl: null,
      shapes: [
        { id: "circle-old", type: "circle", x: 200, y: 180, radius: 40, color: "red", fill: true },
        { id: "line-old", type: "arrow", points: [200, 200, 400, 300], color: "yellow", strokeWidth: 4 },
        { id: "text-old", type: "text", x: 600, y: 400, text: "分散", color: "white", fontSize: 24 },
        { id: "slot-old", type: "slot", x: 800, y: 400, slotKey: "healer-1", color: "green" },
      ],
    });

    expect(document.schemaVersion).toBe(1);
    expect(document.frames[0].aspect).toBe(1.25);
    expect(document.entities.map(({ kind }) => kind)).toEqual(["CIRCLE", "PATH", "TEXT", "TEXT"]);
    expect(document.entities.some((entity) => entity.kind === "PLAYER")).toBe(false);
    expect(document.frames[0].states[2]).toMatchObject({ label: "分散", x: 0.6, y: 0.5 });
    expect(document.frames[0].states[3]?.label).toBe("healer-1");
    expect(document.entities[1]).toMatchObject({
      kind: "PATH",
      settings: {
        arrows: "END",
        points: [
          [0, 0],
          [250, 125],
        ],
      },
    });
    expect(positioningDocumentSchema.safeParse(document).success).toBe(true);
  });

  it("returns an editable grid document for an absent or unsupported legacy configuration", () => {
    const document = createPositioningDocument({
      schemaVersion: 10,
      shapes: [{ type: "image", src: "https://invalid" }],
    });
    expect(document).toMatchObject({
      schemaVersion: 1,
      entities: [],
      frames: [{ title: "站位", mapVersionId: null, aspect: 1.4, states: [] }],
    });
    expect(positioningDocumentSchema.safeParse(document).success).toBe(true);
  });

  it("accepts a Boss spell asset as a first-class icon-only canvas entity", () => {
    const document = createPositioningDocument(null);
    const id = "6fd379c8-38fc-49f7-9e1d-fc8e828a8187";
    const withSpell = {
      ...document,
      entities: [
        {
          id,
          kind: "SPELL" as const,
          spellId: 1299960,
          name: "剧毒洪流",
          iconUrl: "https://assets.example.test/Interface/ICONS/Spell_Shadow_PlagueCloud.png",
          settings: { width: 70, height: 70, marker: null },
        },
      ],
      frames: [
        {
          ...document.frames[0],
          states: [
            {
              entityId: id,
              x: 0.5,
              y: 0.5,
              rotationDeg: 0,
              opacity: 1,
              color: "#ffffff",
              label: "",
              locked: false,
            },
          ],
        },
      ],
    };

    expect(positioningDocumentSchema.safeParse(withSpell).success).toBe(true);
  });

  it("rejects duplicate IDs, incomplete frame references, and untrusted out-of-range values", () => {
    const valid = createPositioningDocument(null);
    const circle = {
      id: "458bc668-a2c7-4e84-9dd5-4db81777f7e9",
      kind: "CIRCLE" as const,
      settings: { width: 140, height: 140, marker: null, fillOpacity: 0.25, strokeWidth: 4, innerRatio: 0 },
    };
    const state = {
      entityId: circle.id,
      x: 0.5,
      y: 0.5,
      rotationDeg: 0,
      opacity: 1,
      color: "#38bdf8",
      label: "",
      locked: false,
    };
    expect(
      positioningDocumentSchema.safeParse({
        ...valid,
        entities: [circle, circle],
        frames: [{ ...valid.frames[0], states: [state, state] }],
      }).success,
    ).toBe(false);
    expect(
      positioningDocumentSchema.safeParse({
        ...valid,
        entities: [circle],
        frames: [{ ...valid.frames[0], states: [{ ...state, x: 10 }] }],
      }).success,
    ).toBe(false);
  });
});
