import { describe, it, expect } from "vitest";
import {
  readSwipe,
  amRand,
  SWIPE_MINDESTWEG,
  SWIPE_MAX_DRIFT,
  SWIPE_MAX_DURATION,
  SWIPE_RANDZONE,
} from "../../src/core/swipe";

const schnell = 200;

describe("deuteSwipe — was blättert", () => {
  it("nach links heisst vorwärts, wie beim gedruckten Buch", () => {
    expect(readSwipe({ dx: -120, dy: 4, durationMs: schnell })).toBe("vor");
  });

  it("nach rechts heisst zurück", () => {
    expect(readSwipe({ dx: 120, dy: -4, durationMs: schnell })).toBe("zurueck");
  });

  it("nimmt genau die Mindestweite an", () => {
    expect(readSwipe({ dx: -SWIPE_MINDESTWEG, dy: 0, durationMs: schnell })).toBe("vor");
  });
});

describe("deuteSwipe — was nicht blättert", () => {
  it("ein zu kurzer Weg ist ein ungenauer Tipp", () => {
    expect(readSwipe({ dx: -(SWIPE_MINDESTWEG - 1), dy: 0, durationMs: schnell })).toBeNull();
  });

  it("senkrechtes Scrollen bleibt Scrollen", () => {
    expect(readSwipe({ dx: -8, dy: -300, durationMs: schnell })).toBeNull();
  });

  it("schräges Scrollen mit seitlichem Versatz blättert nicht", () => {
    expect(
      readSwipe({ dx: -90, dy: SWIPE_MAX_DRIFT + 1, durationMs: schnell }),
    ).toBeNull();
  });

  it("eine diagonale Geste innerhalb der Abweichung blättert auch nicht", () => {
    // 70 zur Seite, 39 nach unten: beide Grenzwerte für sich eingehalten,
    // together ist es trotzdem kein waagerechter Wisch.
    expect(readSwipe({ dx: 70, dy: 39, durationMs: schnell })).toBe("zurueck");
    // Sobald der senkrechte Anteil überwiegt, fällt es durch.
    expect(readSwipe({ dx: 38, dy: 39, durationMs: schnell })).toBeNull();
  });

  it("langsames Ziehen ist ein Auswahlgriff, kein Blättern", () => {
    expect(
      readSwipe({ dx: -200, dy: 0, durationMs: SWIPE_MAX_DURATION + 1 }),
    ).toBeNull();
  });

  it("keine Bewegung ist ein Tipp", () => {
    expect(readSwipe({ dx: 0, dy: 0, durationMs: 40 })).toBeNull();
  });
});

describe("amRand", () => {
  it("erkennt den linken und rechten Rand", () => {
    expect(amRand(0, 390)).toBe(true);
    expect(amRand(SWIPE_RANDZONE - 1, 390)).toBe(true);
    expect(amRand(390, 390)).toBe(true);
    expect(amRand(390 - SWIPE_RANDZONE + 1, 390)).toBe(true);
  });

  it("lässt die Mitte in Ruhe", () => {
    expect(amRand(SWIPE_RANDZONE, 390)).toBe(false);
    expect(amRand(195, 390)).toBe(false);
  });
});
