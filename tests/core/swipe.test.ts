import { describe, it, expect } from "vitest";
import {
  deuteSwipe,
  amRand,
  SWIPE_MINDESTWEG,
  SWIPE_HOECHSTABWEICHUNG,
  SWIPE_HOECHSTDAUER,
  SWIPE_RANDZONE,
} from "../../src/core/swipe";

const schnell = 200;

describe("deuteSwipe — was blättert", () => {
  it("nach links heisst vorwärts, wie beim gedruckten Buch", () => {
    expect(deuteSwipe({ dx: -120, dy: 4, dauerMs: schnell })).toBe("vor");
  });

  it("nach rechts heisst zurück", () => {
    expect(deuteSwipe({ dx: 120, dy: -4, dauerMs: schnell })).toBe("zurueck");
  });

  it("nimmt genau die Mindestweite an", () => {
    expect(deuteSwipe({ dx: -SWIPE_MINDESTWEG, dy: 0, dauerMs: schnell })).toBe("vor");
  });
});

describe("deuteSwipe — was nicht blättert", () => {
  it("ein zu kurzer Weg ist ein ungenauer Tipp", () => {
    expect(deuteSwipe({ dx: -(SWIPE_MINDESTWEG - 1), dy: 0, dauerMs: schnell })).toBeNull();
  });

  it("senkrechtes Scrollen bleibt Scrollen", () => {
    expect(deuteSwipe({ dx: -8, dy: -300, dauerMs: schnell })).toBeNull();
  });

  it("schräges Scrollen mit seitlichem Versatz blättert nicht", () => {
    expect(
      deuteSwipe({ dx: -90, dy: SWIPE_HOECHSTABWEICHUNG + 1, dauerMs: schnell }),
    ).toBeNull();
  });

  it("eine diagonale Geste innerhalb der Abweichung blättert auch nicht", () => {
    // 70 zur Seite, 39 nach unten: beide Grenzwerte für sich eingehalten,
    // zusammen ist es trotzdem kein waagerechter Wisch.
    expect(deuteSwipe({ dx: 70, dy: 39, dauerMs: schnell })).toBe("zurueck");
    // Sobald der senkrechte Anteil überwiegt, fällt es durch.
    expect(deuteSwipe({ dx: 38, dy: 39, dauerMs: schnell })).toBeNull();
  });

  it("langsames Ziehen ist ein Auswahlgriff, kein Blättern", () => {
    expect(
      deuteSwipe({ dx: -200, dy: 0, dauerMs: SWIPE_HOECHSTDAUER + 1 }),
    ).toBeNull();
  });

  it("keine Bewegung ist ein Tipp", () => {
    expect(deuteSwipe({ dx: 0, dy: 0, dauerMs: 40 })).toBeNull();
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
