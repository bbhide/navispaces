import { mirrorRect, shift, turned } from "@/lib/walkthrough/geometry";
import type { FloorFlat, Furniture, Opening, Point, Poly, Rect, Room, Unit, Walkthrough } from "@/lib/walkthrough/types";

/**
 * Kalpataru Park Riviera, Panvel. Built from the developer's published floor plan and master plan (links in `sources`).
 *
 * Room sizes are the printed ones. Everything the documents do not print was measured off the drawings, using the printed
 * rooms as the scale: wall thickness, door and window positions, furniture, and how rooms sit against each other.
 */

// ---------------------------------------------------------------------------------------------------------------------
// Apartment 1, 2 BHK Premia A. Origin: north-west inner corner of the living room.
// ---------------------------------------------------------------------------------------------------------------------

const BATH = { sill: 1.2 };
const ROOM = { sill: 0.75 };

const premiaA: Unit = {
  rooms: [
    { id: "foyer", name: "Entrance foyer", short: "Foyer", metres: "1.07 x 2.38 m", feet: "3'6\" x 7'10\"", finish: "tile", rects: [[0, 5.8, 1.07, 8.18]], stop: "foyer", look: [1, 2] },
    { id: "kitchen", name: "Kitchen", short: "Kitchen", metres: "2.75 x 2.28 m", feet: "9'0\" x 7'6\"", finish: "kitchen", rects: [[1.18, 5.9, 3.93, 8.18]], stop: "kitchen", look: [3.9, 7.1] },
    { id: "utility", name: "Utility", short: "Utility", metres: "0.92 x 1.88 m", feet: "3'0\" x 6'2\"", finish: "utility", rects: [[4.09, 6.3, 5.01, 8.18]], stop: "utility", look: [4.62, 8.1] },
    { id: "living", name: "Living room", short: "Living", metres: "3.05 x 5.80 m", feet: "10'0\" x 19'0\"", finish: "tile", rects: [[0, 0, 3.05, 5.8]], stop: "living", look: [1.2, 0.4] },
    { id: "passage", name: "Passage", short: "Passage", metres: "1.07 m wide", feet: "3'6\" wide", finish: "tile", rects: [[3.05, 3.22, 4.3, 4.29]], stop: "passage", look: [7, 3.75] },
    { id: "toilet", name: "Common toilet", short: "Toilet", metres: "2.28 x 1.37 m", feet: "7'6\" x 4'6\"", finish: "wet", rects: [[3.27, 4.39, 5.55, 5.76]], stop: "toilet", look: [4.95, 5.5] },
    { id: "bedroom", name: "Bedroom", short: "Bedroom", metres: "3.05 x 3.50 m", feet: "10'0\" x 11'6\"", finish: "tile", rects: [[3.17, -0.38, 6.22, 3.12]], stop: "bedroom", look: [5.3, 0.3] },
    { id: "master", name: "Master bedroom", short: "Master bed", metres: "3.05 x 3.65 m", feet: "10'0\" x 12'0\"", finish: "tile", rects: [[6.34, 0.64, 9.39, 4.29], [4.4, 3.22, 6.34, 4.29], [5.92, 4.29, 7.87, 4.9]], stop: "master", look: [8.5, 1.3] },
    { id: "ensuite", name: "Master toilet", short: "Toilet", metres: "1.37 x 2.28 m", feet: "4'6\" x 7'6\"", finish: "wet", rects: [[8.02, 4.39, 9.39, 6.67]], stop: "ensuite", look: [8.55, 6.5] },
  ],
  walls: [
    // West side and the fin beyond the living room window
    [-0.2, -1.15, 0, 8.34],
    [0, -0.15, 3.05, 0],
    // Between living room and bedroom: a column, then a thin wall
    [3.05, -0.55, 3.28, 0.9], [3.05, 0.9, 3.17, 3.22],
    [3.05, -0.55, 6.5, -0.38],
    // Between the bedrooms
    [6.22, -1.15, 6.5, 0.64], [6.22, 0.64, 6.34, 3.22],
    [3.05, 3.12, 6.34, 3.22],
    // Across the end of the passage
    [4.3, 3.22, 4.4, 4.29],
    // Master bedroom
    [6.34, 0.5, 9.39, 0.64], [9.39, -0.12, 9.6, 6.89],
    [3.05, 4.29, 5.92, 4.39], [7.87, 4.29, 9.39, 4.39],
    [5.55, 4.9, 8.02, 5.06],
    // Common toilet
    [3.05, 4.29, 3.27, 5.9], [5.55, 4.29, 5.92, 5.06], [5.55, 5.06, 5.65, 5.62], [3.05, 5.76, 4.6, 5.9], [4.6, 5.62, 5.75, 5.93],
    // Master toilet
    [7.87, 4.29, 8.02, 6.89], [7.87, 6.67, 9.6, 6.89],
    // Kitchen and utility
    [1.07, 5.8, 3.05, 5.9], [1.07, 5.8, 1.18, 8.18], [3.93, 5.76, 4.09, 8.18],
    [4.09, 6.22, 5.12, 6.3], [5.01, 6.22, 5.12, 8.18],
    [-0.2, 8.18, 5.65, 8.34],
  ],
  openings: [
    // The plan draws the entrance door standing open. It is shut here, so the tour does not look out into nothing.
    { kind: "door", at: [-0.2, 7.12, 0, 8.1], leaf: [-0.13, 7.12, -0.09, 8.1] },
    { kind: "window", at: [0.3, -0.15, 2.78, 0], ...ROOM },
    { kind: "window", at: [3.65, -0.55, 5.87, -0.38], ...ROOM },
    { kind: "window", at: [6.77, 0.5, 8.98, 0.64], ...ROOM },
    { kind: "window", at: [9.39, 3.4, 9.6, 4.13], ...ROOM },
    { kind: "door", at: [3.42, 3.12, 4.18, 3.22], leaf: [3.42, 2.36, 3.46, 3.12] },
    { kind: "door", at: [3.43, 4.29, 4.15, 4.39], leaf: [3.43, 4.39, 3.47, 5.1] },
    { kind: "door", at: [4.3, 3.38, 4.4, 4.16], leaf: [4.4, 3.38, 5.17, 3.42] },
    { kind: "door", at: [8.62, 4.29, 9.34, 4.39], leaf: [9.3, 4.39, 9.34, 5.1] },
    { kind: "gap", at: [1.07, 6.62, 1.18, 7.52] },
    // Drawn with the same double line as a window, but it is the only way into the utility, so it is a sliding door here.
    { kind: "slide", at: [3.93, 6.62, 4.09, 7.52] },
    { kind: "window", at: [4.25, 6.22, 4.85, 6.3], ...BATH },
    { kind: "window", at: [5.01, 6.3, 5.12, 8.18], sill: 1 },
    { kind: "window", at: [5.55, 5.06, 5.65, 5.62], ...BATH },
    { kind: "window", at: [7.87, 5.12, 8.02, 5.88], ...BATH },
  ],
  furniture: [
    { kind: "rug", at: [0.6, 0.45, 2.15, 3.02] },
    { kind: "sofa", at: [0.02, 0.77, 0.77, 2.72], back: "w" },
    { kind: "side", at: [0.12, 0.23, 0.6, 0.69] },
    { kind: "side", at: [0.12, 2.79, 0.6, 3.26] },
    { kind: "armchair", at: [1.1, 0.16, 1.92, 0.8], back: "n" },
    { kind: "armchair", at: [1.1, 2.67, 1.92, 3.32], back: "s" },
    { kind: "table", at: [1.1, 1.31, 1.65, 2.22] },
    { kind: "media", at: [2.76, 0.9, 3.05, 2.58], back: "e" },
    { kind: "dining", at: [1.56, 4.45, 3.05, 5.26], seats: 2 },
    { kind: "fridge", at: [1.23, 5.95, 1.93, 6.58], back: "n" },
    { kind: "counter", at: [2.02, 5.9, 3.93, 6.52], back: "n" },
    { kind: "sink", at: [3.3, 6, 3.8, 6.46], back: "n" },
    { kind: "counter", at: [1.18, 7.62, 3.93, 8.18], back: "s" },
    { kind: "hob", at: [2.24, 7.66, 2.88, 8.14], back: "s" },
    { kind: "washer", at: [4.3, 7.67, 4.82, 8.17], back: "s" },
    { kind: "media", at: [3.17, 0.16, 3.57, 1.72], back: "w" },
    { kind: "bed", at: [4.37, 0.16, 6.2, 1.72], back: "e" },
    { kind: "side", at: [5.78, -0.3, 6.22, 0.14] },
    { kind: "side", at: [5.78, 1.74, 6.22, 2.17] },
    { kind: "wardrobe", at: [4.25, 2.52, 6.22, 3.12], back: "s" },
    { kind: "wardrobe", at: [5.93, 4.31, 7.86, 4.9], back: "s" },
    { kind: "basin", at: [3.28, 5.27, 3.87, 5.75], back: "s" },
    { kind: "wc", at: [4.1, 5.1, 4.46, 5.75], back: "s" },
    { kind: "screen", at: [4.69, 4.39, 4.71, 5.62] },
    { kind: "basin", at: [8.03, 4.42, 8.52, 5], back: "w" },
    { kind: "wc", at: [8.03, 5.32, 8.7, 5.67], back: "w" },
    { kind: "screen", at: [8.02, 5.86, 9.39, 5.88] },
    // Master bedroom. Apartment 4 arranges this room the other way round, so these stay last.
    { kind: "desk", at: [6.34, 0.64, 6.78, 1.69], back: "w" },
    { kind: "chair", at: [6.7, 0.88, 7, 1.32], back: "e" },
    { kind: "media", at: [6.34, 1.7, 6.63, 3.2], back: "w" },
    { kind: "bed", at: [7.53, 1.22, 9.38, 2.77], back: "e" },
    { kind: "side", at: [8.93, 0.77, 9.38, 1.2] },
    { kind: "side", at: [8.93, 2.79, 9.38, 3.2] },
  ],
  path: {
    points: {
      foyer: [0.42, 7.55], turn: [0.54, 7.07], kitchen: [1.85, 7.07], utility: [4.42, 7.07],
      dining: [0.7, 5.4], bend: [0.75, 3.75], living: [2.35, 3.75], passage: [3.7, 3.77],
      bedDoor: [3.84, 3.77], bedroom: [3.84, 2.1], bathDoor: [3.8, 3.77], toilet: [3.86, 4.8],
      hall: [5.6, 3.77], master: [7.05, 3.7], suiteDoor: [8.94, 3.7], ensuite: [8.94, 4.85],
    },
    links: [
      ["foyer", "turn"], ["turn", "kitchen"], ["kitchen", "utility"], ["turn", "dining"], ["dining", "bend"], ["bend", "living"],
      ["living", "passage"], ["passage", "bathDoor"], ["bathDoor", "bedDoor"], ["bathDoor", "toilet"], ["bedDoor", "bedroom"],
      ["bedDoor", "hall"], ["hall", "master"], ["master", "suiteDoor"], ["suiteDoor", "ensuite"],
    ],
  },
};

// ---------------------------------------------------------------------------------------------------------------------
// Apartment 4, 2 BHK Premia A. Its plan is apartment 1 turned half way round, with two differences: a window beside the
// dining table, and the master bedroom's bed against the opposite wall.
// ---------------------------------------------------------------------------------------------------------------------

const masterOtherWay: Furniture[] = [
  { kind: "desk", at: [8.94, 0.66, 9.38, 1.4], back: "e" },
  { kind: "chair", at: [8.72, 0.81, 9.02, 1.25], back: "w" },
  { kind: "media", at: [9.1, 1.42, 9.38, 2.72], back: "e" },
  { kind: "bed", at: [6.35, 1.24, 8.2, 2.78], back: "w" },
  { kind: "side", at: [6.35, 0.78, 6.78, 1.22] },
  { kind: "side", at: [6.35, 2.8, 6.78, 3.21] },
];
const diningWindow: Opening = { kind: "window", at: [-0.2, 4.57, 0, 5.32], ...ROOM };

const premiaATurned = turned({
  ...premiaA,
  rooms: premiaA.rooms.map((r): Room => (r.id === "master" ? { ...r, look: [6.9, 1.6] } : r)),
  openings: [...premiaA.openings, diningWindow],
  furniture: [...premiaA.furniture.slice(0, -6), ...masterOtherWay],
  path: { ...premiaA.path, points: { ...premiaA.path.points, master: [8.2, 3.7] } },
});

// ---------------------------------------------------------------------------------------------------------------------
// Apartment 2, 3 BHK Grande A. Origin: north-west inner corner of the entrance foyer.
// ---------------------------------------------------------------------------------------------------------------------

const grandeA: Unit = {
  rooms: [
    { id: "foyer", name: "Entrance foyer", short: "Foyer", metres: "1.07 x 2.38 m", feet: "3'6\" x 7'10\"", finish: "tile", rects: [[0, 0, 1.07, 2.38]], stop: "foyer", look: [1, 6] },
    { id: "kitchen", name: "Kitchen", short: "Kitchen", metres: "2.75 x 2.28 m", feet: "9'0\" x 7'6\"", finish: "kitchen", rects: [[1.18, 0, 3.93, 2.28]], stop: "kitchen", look: [3.9, 1.1] },
    { id: "utility", name: "Utility", short: "Utility", metres: "0.92 x 1.88 m", feet: "3'0\" x 6'2\"", finish: "utility", rects: [[4.09, 0, 5.01, 1.88]], stop: "utility", look: [4.62, 0.1] },
    { id: "living", name: "Living room", short: "Living", metres: "3.05 x 6.25 m", feet: "10'0\" x 20'6\"", finish: "tile", rects: [[0, 2.38, 3.05, 8.63]], stop: "living", look: [1.9, 8.2] },
    { id: "bedroom2", name: "Bedroom 2", short: "Bed 2", metres: "3.25 x 3.35 m", feet: "10'8\" x 11'0\"", finish: "tile", rects: [[-3.33, 5.69, -0.08, 9.04], [-1.08, 4.22, -0.08, 5.69]], stop: "bedroom2", look: [-2.5, 8.4] },
    { id: "ensuite2", name: "Bedroom 2 toilet", short: "Toilet", metres: "2.15 x 1.37 m", feet: "7'1\" x 4'6\"", finish: "wet", rects: [[-3.33, 4.22, -1.18, 5.59]], stop: "ensuite2", look: [-2.9, 4.55] },
    { id: "passage", name: "Passage", short: "Passage", metres: "1.07 m wide", feet: "3'6\" wide", finish: "tile", rects: [[3.05, 3.87, 4.3, 4.94]], stop: "passage", look: [7, 4.4] },
    // The plan prints "2.28 x 1.27 (7'6" x 4'6")". The two do not agree: 4'6" is 1.37 m. The room is drawn 1.37 m deep
    // against the rooms around it, so the model uses 1.37 and the list shows the figures as printed.
    { id: "toilet", name: "Common toilet", short: "Toilet", metres: "2.28 x 1.27 m", feet: "7'6\" x 4'6\"", finish: "wet", rects: [[3.27, 2.4, 5.55, 3.77]], stop: "toilet", look: [4.95, 2.65] },
    { id: "bedroom", name: "Bedroom", short: "Bedroom", metres: "3.05 x 3.05 m", feet: "10'0\" x 10'0\"", finish: "tile", rects: [[3.17, 5.04, 6.22, 8.09]], stop: "bedroom", look: [5.5, 7.6] },
    { id: "master", name: "Master bedroom", short: "Master bed", metres: "3.20 x 3.50 m", feet: "10'6\" x 11'6\"", finish: "tile", rects: [[6.32, 3.87, 9.52, 7.37], [4.4, 3.87, 6.32, 4.94], [5.9, 3.27, 7.98, 3.87]], stop: "master", look: [8.6, 6.7] },
    { id: "ensuite", name: "Master toilet", short: "Toilet", metres: "1.37 x 2.28 m", feet: "4'6\" x 7'6\"", finish: "wet", rects: [[8.15, 1.49, 9.52, 3.77]], stop: "ensuite", look: [8.7, 1.7] },
  ],
  walls: [
    [-0.18, -0.17, 5.62, 0],
    // West side of the foyer and living room: a wall, a thinner stretch beside bedroom 2, then a column
    [-0.18, 0, 0, 4.58], [-0.08, 4.58, 0, 7.73], [-0.18, 7.73, 0, 9.2],
    // Kitchen and utility
    [1.07, 0, 1.18, 2.38], [1.07, 2.28, 3.05, 2.38], [3.93, 0, 4.09, 2.4],
    [4.09, 1.88, 5.12, 1.96], [5.01, 0, 5.12, 1.96],
    // Common toilet
    [3.05, 2.24, 3.27, 3.87], [3.05, 2.28, 4.57, 2.4], [4.57, 2.24, 5.75, 2.54], [5.55, 2.54, 5.65, 3.13], [5.55, 3.13, 5.9, 3.87],
    [3.05, 3.77, 5.9, 3.87],
    // Master toilet and the wardrobe recess beside it
    [5.55, 3.13, 8.15, 3.27], [7.98, 1.3, 8.15, 3.87], [7.98, 1.3, 9.72, 1.49], [7.98, 3.77, 9.52, 3.87],
    // Master bedroom, with the fin beyond its window
    [9.52, 1.3, 9.72, 8.1], [6.5, 7.37, 9.52, 7.5],
    [4.3, 3.87, 4.4, 4.94],
    // Bedroom
    [3.05, 4.94, 6.32, 5.04], [6.22, 4.94, 6.32, 7.37], [6.22, 7.33, 6.5, 8.83], [3.05, 8.09, 6.5, 8.24],
    [3.05, 4.94, 3.17, 7.3], [3.05, 7.3, 3.26, 9.8],
    [0, 8.63, 3.05, 8.77],
    // Bedroom 2 and its toilet, with the fins at both ends
    [-3.5, 3.24, -3.33, 9.8], [-3.5, 4.08, -0.18, 4.22], [-3.33, 5.59, -1.08, 5.69], [-1.18, 4.22, -1.08, 5.69], [-3.5, 9.04, 0, 9.2],
  ],
  openings: [
    // Shut, as in apartment 1.
    { kind: "door", at: [-0.18, 0.07, 0, 1.03], leaf: [-0.12, 0.07, -0.08, 1.03] },
    { kind: "window", at: [-0.18, 2.87, 0, 3.6], ...ROOM },
    { kind: "window", at: [0.33, 8.63, 2.78, 8.77], ...ROOM },
    { kind: "window", at: [3.66, 8.09, 5.85, 8.24], ...ROOM },
    { kind: "window", at: [6.82, 7.37, 9.03, 7.5], ...ROOM },
    { kind: "window", at: [9.52, 4.03, 9.72, 4.77], ...ROOM },
    { kind: "window", at: [-2.83, 9.04, -0.65, 9.2], ...ROOM },
    { kind: "door", at: [-0.08, 4.68, 0, 5.46], leaf: [-0.86, 4.68, -0.08, 4.72] },
    { kind: "door", at: [-1.18, 4.84, -1.08, 5.54], leaf: [-1.88, 5.5, -1.18, 5.54] },
    { kind: "door", at: [3.42, 3.77, 4.14, 3.87], leaf: [3.42, 3.07, 3.46, 3.77] },
    { kind: "door", at: [3.34, 4.94, 4.1, 5.04], leaf: [3.34, 5.04, 3.38, 5.8] },
    { kind: "door", at: [4.3, 4.02, 4.4, 4.78], leaf: [4.4, 4.74, 5.17, 4.78] },
    { kind: "door", at: [8.77, 3.77, 9.47, 3.87], leaf: [9.43, 3.07, 9.47, 3.77] },
    { kind: "gap", at: [1.07, 0.66, 1.18, 1.56] },
    { kind: "slide", at: [3.93, 0.66, 4.09, 1.54] },
    { kind: "window", at: [4.28, 1.88, 4.85, 1.96], ...BATH },
    { kind: "window", at: [5.01, 0, 5.12, 1.88], sill: 1 },
    { kind: "window", at: [5.55, 2.54, 5.65, 3.13], ...BATH },
    { kind: "window", at: [7.98, 2.3, 8.15, 3.03], ...BATH },
    { kind: "window", at: [-2.62, 4.08, -1.87, 4.22], ...BATH },
  ],
  furniture: [
    { kind: "counter", at: [1.18, 0, 3.93, 0.58], back: "n" },
    { kind: "hob", at: [2.24, 0.04, 2.88, 0.54], back: "n" },
    { kind: "fridge", at: [1.24, 1.62, 1.93, 2.24], back: "s" },
    { kind: "counter", at: [2.02, 1.66, 3.93, 2.28], back: "s" },
    { kind: "sink", at: [3.33, 1.72, 3.83, 2.2], back: "s" },
    { kind: "washer", at: [4.3, 0.02, 4.82, 0.52], back: "n" },
    { kind: "dining", at: [1.28, 2.97, 3.05, 3.78], seats: 3 },
    { kind: "rug", at: [0.93, 5.6, 2.4, 8.15] },
    { kind: "sofa", at: [2.32, 5.88, 3.04, 7.83], back: "e" },
    { kind: "armchair", at: [1.17, 5.28, 1.96, 5.92], back: "n" },
    { kind: "armchair", at: [1.17, 7.8, 1.96, 8.45], back: "s" },
    { kind: "table", at: [1.42, 6.44, 1.97, 7.35] },
    { kind: "side", at: [2.48, 5.36, 2.95, 5.83] },
    { kind: "side", at: [2.48, 7.9, 2.95, 8.37] },
    { kind: "media", at: [0, 6.08, 0.3, 7.75], back: "w" },
    { kind: "wardrobe", at: [4.22, 5.04, 6.22, 5.65], back: "n" },
    { kind: "bed", at: [4.36, 6.18, 6.21, 7.7], back: "e" },
    { kind: "side", at: [5.76, 7.72, 6.21, 8.08] },
    { kind: "media", at: [3.17, 6.18, 3.46, 7.28], back: "w" },
    { kind: "wardrobe", at: [5.92, 3.27, 7.96, 3.86], back: "n" },
    { kind: "bed", at: [7.65, 5.27, 9.51, 6.8], back: "e" },
    { kind: "side", at: [9.06, 4.82, 9.51, 5.25] },
    { kind: "side", at: [9.06, 6.82, 9.51, 7.25] },
    { kind: "media", at: [6.32, 4.96, 6.6, 6.46], back: "w" },
    { kind: "desk", at: [6.32, 6.48, 6.76, 7.33], back: "w" },
    { kind: "chair", at: [6.68, 6.7, 6.98, 7.14], back: "e" },
    { kind: "wardrobe", at: [-3.32, 5.69, -1.33, 6.28], back: "n" },
    { kind: "bed", at: [-3.32, 6.95, -1.45, 8.48], back: "w" },
    { kind: "side", at: [-3.32, 6.5, -2.84, 6.93] },
    { kind: "side", at: [-3.32, 8.5, -2.84, 8.95] },
    { kind: "media", at: [-0.47, 7.05, -0.18, 8.23], back: "e" },
    { kind: "desk", at: [-0.62, 8.25, -0.18, 9.02], back: "e" },
    { kind: "chair", at: [-0.84, 8.42, -0.54, 8.86], back: "w" },
    { kind: "basin", at: [3.28, 2.41, 3.87, 2.9], back: "n" },
    { kind: "wc", at: [4.1, 2.41, 4.45, 3.08], back: "n" },
    { kind: "screen", at: [4.69, 2.54, 4.71, 3.77] },
    { kind: "basin", at: [8.16, 3.18, 8.63, 3.75], back: "w" },
    { kind: "wc", at: [8.16, 2.58, 8.82, 2.93], back: "w" },
    { kind: "screen", at: [8.15, 2.29, 9.52, 2.31] },
    { kind: "basin", at: [-1.77, 4.23, -1.2, 4.72], back: "n" },
    { kind: "wc", at: [-2.36, 4.23, -2.02, 4.9], back: "n" },
    { kind: "screen", at: [-2.59, 4.22, -2.57, 5.59] },
  ],
  path: {
    points: {
      foyer: [0.42, 0.6], turn: [0.54, 1.1], kitchen: [1.85, 1.1], utility: [4.42, 1.1],
      dining: [0.6, 2.6], bend: [0.6, 4.4], living: [0.6, 5.07], bed2In: [-0.62, 5.07], bedroom2: [-0.72, 6.4], ensuite2: [-1.6, 5.1],
      passage: [3.6, 4.4], bedDoor: [3.74, 4.4], bathDoor: [3.8, 4.4], bedroom: [3.76, 5.95], toilet: [3.86, 3.35],
      hall: [5.6, 4.38], master: [7.15, 4.45], suiteDoor: [9.08, 4.4], ensuite: [9.05, 3.3],
    },
    links: [
      ["foyer", "turn"], ["turn", "kitchen"], ["kitchen", "utility"], ["turn", "dining"], ["dining", "bend"], ["bend", "living"],
      ["living", "bed2In"], ["bed2In", "bedroom2"], ["bed2In", "ensuite2"], ["bend", "passage"], ["passage", "bedDoor"],
      ["bedDoor", "bathDoor"], ["bedDoor", "bedroom"], ["bathDoor", "toilet"], ["bathDoor", "hall"], ["hall", "master"],
      ["master", "suiteDoor"], ["suiteDoor", "ensuite"],
    ],
  },
};

// ---------------------------------------------------------------------------------------------------------------------
// Wing A, typical floor. Origin: the middle of the main passage.
// ---------------------------------------------------------------------------------------------------------------------

/** Read off the floor plan with a rough scale; 1.03 brings those readings to the printed passage and room widths. */
const read = (...r: number[]): Rect => r.map((v) => Math.round(v * 103) / 100) as unknown as Rect;

const fromUnit = (no: number, type: string, unit: Unit, origin: Point): FloorFlat => ({
  no, type, unit, origin,
  solid: unit.walls.map((r) => shift(r, origin)),
  rooms: unit.rooms.flatMap((r) => r.rects.map((x) => shift(x, origin))),
  gaps: unit.openings.filter((o) => o.kind !== "window").map((o) => shift(o.at, origin)),
});

// Apartment 5, 2 BHK Premia D, is drawn as apartment 1 mirrored left to right, with the dining space labelled on its own.
const five = fromUnit(5, "2 BHK Premia D", premiaA, [0, 0]);
const placeFive = (r: Rect) => shift(mirrorRect(r), [-8.36, -7.9]);

const flats: FloorFlat[] = [
  fromUnit(1, "2 BHK Premia A", premiaA, [8.31, -7.9]),
  {
    ...fromUnit(2, "3 BHK Grande A", grandeA, [8.31, 0.47]),
    tour: {
      slug: "grande-a",
      file: "/tours/kalpataru-grande-a.html",
      // Shown while the walkthrough loads. Each one is from the floor plan brochure, or describes this model.
      facts: [
        "This is the only 3 BHK of the six flats on a typical Wing A floor. The other five are 2 BHKs.",
        "The living and dining room runs 6.25 m from end to end, which is 20 feet 6 inches.",
        "The brochure counts four towers in 2.3 acres of landscaping. Wing A is named Indigo and Wing B is named Bleu.",
        "The brochure puts Panvel Junction station 6 minutes away and the upcoming Navi Mumbai airport 10 minutes away.",
        "The second floor is an eco-deck with a landscaped garden, one level above the podium.",
        "The pool area is called the Ripples zone: a swimming pool, a kids\u2019 pool, a pool deck and a water feature.",
        "Piped gas, a granite kitchen platform and a video door phone are on the brochure\u2019s specification list.",
        "The daylight in this walkthrough follows the real sun over Panvel. Use the Light button to change the hour.",
      ],
    },
  },
  {
    no: 3, type: "2 BHK Optima A", origin: [0, 0],
    solid: [
      read(-8, 3.95, -4.2, 7.15), read(-6.75, 7, -5, 7.75), read(-5.1, 3.95, -2.6, 9.15), read(-4.2, 1.8, -2.6, 4.1), read(-2.85, 1.8, 0.4, 7.2),
      read(-1, 1, 0.4, 1.9), read(0.25, 3.65, 4.85, 6.15), read(0.25, 3.65, 3.4, 7.7),
    ],
    rooms: [
      read(-2.72, 1.92, 0.25, 7.08), read(-0.88, 1, 0.25, 1.95), read(-4.95, 4.1, -2.7, 5.08), read(-4.1, 1.95, -2.78, 4), read(-4.98, 5.2, -2.78, 7.9),
      read(-4.95, 8.05, -2.75, 9.02), read(-7.95, 4.1, -5.1, 7), read(-6.65, 6.9, -5.1, 7.62), read(0.38, 3.8, 3.28, 7.58), read(3.4, 3.8, 4.72, 6.03),
    ],
    gaps: [
      read(-5.15, 4.25, -4.9, 5), read(-4.3, 5.05, -3.4, 5.3), read(-3.6, 3.95, -2.9, 4.15), read(-4.2, 7.85, -3.2, 8.15), read(0.2, 3.95, 0.42, 4.75),
      read(3.25, 4.6, 3.45, 5.4),
    ],
  },
  fromUnit(4, "2 BHK Premia A", premiaATurned, [-8.36, 8.65]),
  { ...five, unit: undefined, solid: five.solid.map(placeFive), rooms: five.rooms.map(placeFive), gaps: five.gaps.map(placeFive) },
  {
    no: 6, type: "2 BHK Optima B", origin: [0, 0],
    solid: [
      read(-1.6, -9.65, 1.7, -4.15), read(1.5, -9.65, 4, -4.15), read(3.85, -8.75, 7.1, -5.6), read(5.3, -9.35, 7.1, -8.6), read(-4.65, -9.5, -1.5, -5.45),
      read(-6.05, -7.85, -4.5, -5.4), read(-2.6, -6.1, -1.45, -4.15),
    ],
    rooms: [
      read(-1.45, -9.5, 1.52, -4.3), read(1.5, -6.65, 3.85, -5.72), read(1.65, -9.5, 3.85, -6.8), read(1.65, -5.6, 3.88, -4.3), read(4, -8.6, 6.95, -5.75),
      read(5.42, -9.2, 6.95, -8.55), read(-4.52, -9.35, -1.6, -6.15), read(-4.5, -6.2, -2.72, -5.6), read(-5.9, -7.7, -4.65, -5.55), read(-2.45, -5.95, -1.55, -4.3),
    ],
    gaps: [
      read(-1.1, -4.35, -0.2, -4.1), read(-1.65, -6.95, -1.4, -6.2), read(2.35, -6.85, 3.15, -6.6), read(3.8, -6.6, 4.05, -5.8), read(1.75, -5.8, 2.55, -5.55),
      read(-4.7, -6.9, -4.45, -6.2),
    ],
  },
];

// ---------------------------------------------------------------------------------------------------------------------
// Site, traced from the master plan in the units of its image. The two "6.00 m wide driveway" labels and Wing A's length
// from its floor plan both give about 11 units to the metre.
// ---------------------------------------------------------------------------------------------------------------------

const p = (...n: number[]): Point[] => n.flatMap((v, i) => (i % 2 ? [] : [[v, n[i + 1]] as Point]));
const box = (x0: number, y0: number, x1: number, y1: number): Poly => ({ points: p(x0, y0, x1, y0, x1, y1, x0, y1) });
const hole = (x0: number, y0: number, x1: number, y1: number) => box(x0, y0, x1, y1).points;

const footprint = p(445, 492, 1645, 498, 1645, 860, 1100, 816, 1045, 818, 1020, 835, 1000, 880, 985, 960, 955, 1030, 905, 1210, 880, 1242, 850, 1248, 445, 1248);

const NO_PLANS = "The documents do not state a floor count or show floor plans for this wing. It is drawn at the same height as Wings A and B.";

export const kalpataruParkRiviera: Walkthrough = {
  slug: "kalpataru-park-riviera",
  name: "Kalpataru Park Riviera",
  place: "Panvel, Navi Mumbai",
  owner: "Kalpataru",
  price: { value: "₹1.22 Cr", note: "2 bed residences from ₹1.22 Cr, all inclusive, per the developer's website on 22 December 2026." },
  facts: [
    { label: "Towers", value: "Four: Wing A (Indigo), Wing B (Bleu), Wing C and Wing D" },
    { label: "Landscaping", value: "“2.3 acres of lush landscaping”, as the brochure words it" },
    { label: "MahaRERA, Wings A and B", value: "P52000031831" },
    { label: "MahaRERA, Wings C and D", value: "P52000027454" },
    { label: "Carpet areas", value: "Not stated in the documents" },
  ],
  notes: [
    "Wings A and B have published plans up to the 18th floor. No floor count is stated for Wings C and D, so they are drawn at the same height.",
    "Ceiling height is not stated in the documents. The model uses 2.9 m.",
    "Site shapes are traced from the master plan, which is not to scale. Trees and heights are indicative.",
    "Dotted ledges outside the windows are left out, because the plans do not show them as usable space.",
    "The plan prints the common toilet of apartment 2 as 2.28 x 1.27 m but 7'6\" x 4'6\", which do not agree. The model follows the drawing, which matches the size in feet.",
  ],
  sources: [
    { name: "Project page", url: "https://www.kalpataru.com/navi-mumbai/kalpataru-park-riviera" },
    { name: "Floor plan (PDF)", url: "https://d2j4tkbto6uvqv.cloudfront.net/kalpataru/1769689891.pdf" },
    { name: "Master plan (PDF)", url: "https://d2j4tkbto6uvqv.cloudfront.net/kalpataru/1769689892.pdf" },
  ],
  ceiling: 2.9,
  floor: {
    wing: "a",
    title: "Wing A, typical floor",
    note: "Floors 3 to 7, 9 to 12 and 14 to 17.",
    flats,
    parts: [
      { kind: "passage", name: "Main passage, 1.85 m wide", at: read(-8.1, -0.85, 8, 1) },
      { kind: "passage", name: "Passage by apartment 4", at: read(-8.1, 1, -6.5, 1.65) },
      { kind: "passage", name: "Passage by apartment 2", at: read(6, 1, 8, 1.65) },
      { kind: "passage", name: "Passage to apartment 6, 1.50 m wide", at: read(-1.25, -4.15, 0.2, -0.85) },
      { kind: "stairs", name: "Stairs", at: read(-6, -4.1, -1.35, -0.95) },
      { kind: "stairs", name: "Stairs", at: read(3.95, -5.5, 7.85, -0.95) },
      { kind: "lift", name: "Lift", at: read(0.5, 1.1, 2.5, 3.6) },
      { kind: "lift", name: "Lift", at: read(2.65, 1.1, 4.75, 3.6) },
      { kind: "shaft", name: "Service shafts", at: read(-4.15, 1.05, -1.05, 1.78) },
    ],
  },
  site: {
    scale: 10.97,
    north: "left",
    storeys: 19, // ground and 1st to 18th
    storeyHeight: 3.05,
    deckHeight: 6.1, // the eco-deck is the 2nd floor
    ground: {
      points: p(410, 373, 1675, 373, 1720, 390, 1738, 430, 1712, 952, 1640, 938, 1150, 888, 1112, 905, 1088, 970, 975, 1350, 945, 1515, 890, 1530, 700, 1452, 335, 1322, 308, 1262, 325, 995, 228, 985, 285, 735, 330, 440, 355, 395),
    },
    podium: { points: footprint },
    paths: [
      { level: "ground", tone: "paving", shape: box(305, 700, 443, 836) },
      { level: "ground", tone: "paving", shape: box(345, 1012, 443, 1074) },
      { level: "ground", tone: "paving", shape: box(617, 392, 680, 480) },
      { level: "ground", tone: "paving", shape: box(1026, 392, 1088, 478) },
      { level: "ground", tone: "paving", shape: box(1437, 392, 1500, 478) },
      { level: "deck", tone: "paving", shape: { points: p(654, 705, 896, 705, 896, 748, 700, 748, 654, 748) } },
      { level: "deck", tone: "planting", shape: box(702, 750, 850, 1020) },
    ],
    wings: [
      {
        id: "a", name: "Wing A", enter: true, note: "“Indigo”. Published plans run to the 18th floor.",
        shape: {
          points: p(464, 866, 538, 866, 538, 883, 530, 884, 530, 906, 555, 908, 555, 915, 578, 915, 578, 896, 570, 894, 570, 866, 653, 866, 653, 935, 656, 936, 656, 1002, 653, 1003, 653, 1110, 650, 1111, 650, 1213, 641, 1214, 641, 1246, 570, 1246, 570, 1231, 578, 1229, 578, 1190, 553, 1190, 553, 1205, 530, 1207, 530, 1230, 538, 1232, 538, 1246, 464, 1246, 464, 1213, 455, 1212, 455, 1147, 538, 1145, 538, 1122, 450, 1122, 450, 1107, 438, 1106, 438, 1012, 448, 1010, 448, 980, 485, 978, 485, 967, 455, 967, 455, 900, 464, 899),
          holes: [hole(560, 970, 596, 1002), hole(505, 1015, 538, 1052), hole(560, 1104, 594, 1144)],
        },
      },
      {
        id: "b", name: "Wing B", enter: false, note: "“Bleu”. Published plans run to the 18th floor. Its floors are not built in this version, so you cannot go inside.",
        shape: {
          points: p(445, 503, 478, 502, 478, 495, 541, 495, 543, 582, 569, 582, 569, 490, 585, 489, 585, 482, 678, 482, 678, 491, 712, 492, 712, 530, 724, 530, 724, 496, 792, 496, 792, 505, 825, 506, 825, 576, 809, 577, 809, 570, 785, 570, 785, 592, 767, 594, 767, 618, 808, 616, 808, 610, 825, 610, 825, 703, 792, 703, 792, 693, 761, 693, 761, 703, 722, 703, 722, 685, 652, 735, 652, 836, 570, 836, 570, 820, 578, 818, 578, 788, 553, 788, 553, 796, 530, 798, 530, 820, 538, 822, 538, 836, 464, 836, 464, 804, 455, 803, 455, 737, 467, 735, 467, 703, 447, 702, 447, 677, 458, 675, 458, 610, 470, 608, 470, 594, 485, 592, 485, 570, 461, 570, 461, 578, 445, 578),
          holes: [hole(638, 548, 678, 584), hole(511, 594, 532, 640), hole(508, 700, 538, 734), p(572, 636, 638, 636, 638, 670, 602, 694, 638, 732, 572, 733)],
        },
      },
      {
        id: "c", name: "Wing C", enter: false, note: `${NO_PLANS} You cannot go inside in this version.`,
        shape: {
          points: p(853, 503, 887, 502, 887, 494, 954, 494, 954, 576, 978, 576, 978, 490, 994, 489, 994, 478, 1086, 478, 1086, 487, 1121, 490, 1121, 526, 1132, 526, 1132, 494, 1200, 494, 1200, 502, 1232, 503, 1232, 578, 1216, 577, 1216, 570, 1193, 570, 1193, 592, 1184, 594, 1184, 618, 1216, 616, 1216, 610, 1232, 610, 1232, 678, 1200, 680, 1200, 688, 1168, 690, 1165, 697, 1097, 697, 1097, 657, 1082, 657, 1082, 680, 1016, 682, 1016, 693, 990, 694, 988, 702, 921, 702, 921, 693, 889, 693, 889, 702, 853, 702, 853, 609, 868, 609, 870, 617, 912, 617, 912, 593, 895, 592, 895, 570, 870, 570, 868, 577, 853, 578),
          holes: [hole(1048, 548, 1087, 578), hole(955, 601, 992, 632), hole(1099, 601, 1132, 638)],
        },
      },
      {
        id: "d", name: "Wing D", enter: false, note: `${NO_PLANS} You cannot go inside in this version.`,
        shape: {
          points: p(1264, 503, 1298, 502, 1298, 494, 1366, 494, 1366, 576, 1388, 576, 1388, 490, 1405, 488, 1405, 478, 1499, 478, 1499, 487, 1532, 490, 1532, 526, 1543, 526, 1543, 494, 1612, 494, 1612, 502, 1645, 503, 1645, 578, 1626, 577, 1626, 570, 1603, 570, 1603, 592, 1586, 594, 1586, 618, 1627, 616, 1627, 610, 1645, 610, 1645, 702, 1607, 702, 1607, 688, 1583, 688, 1583, 702, 1510, 702, 1508, 694, 1484, 693, 1484, 682, 1418, 680, 1418, 657, 1402, 657, 1402, 697, 1335, 697, 1335, 692, 1298, 690, 1298, 680, 1264, 678, 1264, 610, 1278, 610, 1280, 617, 1322, 617, 1322, 593, 1305, 592, 1305, 570, 1280, 570, 1278, 577, 1264, 578),
          holes: [hole(1461, 548, 1498, 578), hole(1368, 601, 1400, 632), hole(1507, 601, 1543, 632)],
        },
      },
    ],
    items: [
      { id: "17", no: 17, name: "Seating lounge", level: "deck", tone: "lawn", shapes: [box(690, 1054, 800, 1132)] },
      { id: "18", no: 18, name: "Stepping stones", level: "deck", tone: "paving", shapes: [box(784, 1133, 900, 1147), box(654, 1148, 686, 1244)] },
      { id: "19", no: 19, name: "Party lawn", level: "deck", tone: "lawn", shapes: [{ points: p(690, 1149, 918, 1149, 902, 1205, 880, 1236, 690, 1240) }] },
      { id: "20", no: 20, name: "Clubhouse", level: "deck", tone: "roof", height: 3, shapes: [{ points: p(804, 1060, 937, 1060, 916, 1130, 804, 1130) }] },
      { id: "21", no: 21, name: "Entry to clubhouse", level: "deck", tone: "wood", shapes: [box(896, 1024, 934, 1046)] },
      { id: "22", no: 22, name: "Walking trail", level: "deck", tone: "paving", shapes: [box(880, 750, 896, 1020), box(700, 1022, 894, 1050), box(898, 704, 1643, 720)] },
      { id: "23", no: 23, name: "Kids' pool", level: "deck", tone: "water", shapes: [box(738, 974, 786, 1012)] },
      { id: "24", no: 24, name: "Swimming pool", level: "deck", tone: "water", shapes: [box(730, 768, 819, 948)] },
      { id: "25", no: 25, name: "Pool deck", level: "deck", tone: "wood", shapes: [{ points: p(820, 768, 848, 768, 848, 1010, 788, 1010, 788, 973, 737, 973, 737, 949, 820, 949) }] },
      { id: "26", no: 26, name: "Water feature", level: "deck", tone: "water", shapes: [box(716, 768, 728, 895)] },
      { id: "27", no: 27, name: "Alfresco lounge", level: "deck", tone: "paving", shapes: [box(657, 750, 698, 1145)] },
      { id: "28", no: 28, name: "Celebration lawn", level: "deck", tone: "lawn", shapes: [{ points: p(898, 722, 1096, 722, 1096, 796, 1050, 798, 1018, 820, 996, 880, 980, 955, 898, 955) }] },
      { id: "29", no: 29, name: "Green grove", level: "deck", tone: "planting", shapes: [{ points: p(1018, 822, 1022, 835, 1000, 880, 985, 960, 955, 1030, 938, 1040, 938, 957, 981, 957, 998, 880) }] },
      { id: "30", no: 30, name: "Outdoor fitness zone", level: "deck", tone: "play", shapes: [box(1098, 722, 1222, 798)] },
      { id: "31", no: 31, name: "Whoopee zone", level: "deck", tone: "play", shapes: [box(1250, 722, 1408, 804)] },
      { id: "32", no: 32, name: "Senior citizens' cove", level: "deck", tone: "planting", shapes: [{ points: p(1100, 802, 1248, 808, 1420, 810, 1440, 822, 1640, 824, 1640, 858, 1100, 815) }] },
      { id: "33", no: 33, name: "Tot lot area", level: "deck", tone: "court", shapes: [box(1445, 722, 1510, 820)] },
      { id: "34", no: 34, name: "Play-up zone", level: "deck", tone: "court", shapes: [box(1512, 722, 1622, 820)] },
      { id: "35", no: 35, name: "Amphitheatre", level: "deck", tone: "wood", shapes: [box(852, 757, 877, 1018)] },
      { id: "main-gate", name: "Main entrance gate", level: "ground", tone: "roof", height: 2.4, shapes: [{ points: p(287, 735, 310, 735, 300, 820, 264, 815) }] },
      { id: "service-gate", name: "Service entrance gate", level: "ground", tone: "roof", height: 2.4, shapes: [{ points: p(1700, 865, 1717, 865, 1711, 948, 1692, 948) }] },
      { id: "1", no: 1, name: "Driveway", level: "ground", tone: "road", shapes: [{ points: p(400, 408, 1670, 408, 1700, 440, 1688, 905, 1125, 856, 1082, 870, 1052, 920, 950, 1270, 922, 1304, 380, 1304, 360, 1270, 353, 840, 365, 700, 365, 470, 380, 420), holes: [footprint] }] },
      { id: "2", no: 2, name: "Walking trail", level: "ground", tone: "paving", shapes: [box(385, 1306, 922, 1320), box(405, 392, 1670, 406), box(346, 1080, 357, 1268)] },
      { id: "3", no: 3, name: "Multi-purpose sports court", level: "ground", tone: "court", shapes: [{ points: p(765, 1338, 955, 1388, 935, 1482, 735, 1430) }] },
      { id: "4", no: 4, name: "Spectators' zone", level: "ground", tone: "wood", shapes: [{ points: p(872, 1344, 930, 1359, 927, 1376, 868, 1360) }] },
      { id: "5", no: 5, name: "Periphery landscape", level: "ground", tone: "planting", shapes: [{ points: p(322, 1000, 344, 1000, 344, 1262, 312, 1258) }] },
      { id: "6", no: 6, name: "Tree canopy", level: "ground", tone: "paving", shapes: [{ points: p(672, 1334, 756, 1344, 748, 1390, 662, 1360) }] },
      { id: "7", no: 7, name: "Net cricket", level: "ground", tone: "lawn", shapes: [{ points: p(605, 1348, 745, 1393, 736, 1430, 592, 1385) }] },
      { id: "8", no: 8, name: "Relaxing niche", level: "ground", tone: "wood", shapes: [box(470, 1334, 530, 1358)] },
      { id: "9", no: 9, name: "Seating area", level: "ground", tone: "wood", shapes: [box(320, 670, 345, 696), box(320, 862, 345, 896)] },
      { id: "10", no: 10, name: "Staff washroom", level: "ground", tone: "room", shapes: [box(458, 1098, 480, 1124), box(566, 1226, 588, 1245), box(569, 490, 588, 532), box(978, 490, 997, 530), box(1388, 490, 1407, 530)] },
      { id: "11", no: 11, name: "Parcel drop-off", level: "ground", tone: "room", shapes: [box(494, 768, 525, 798)] },
      { id: "12", no: 12, name: "Medical consultation room", level: "ground", tone: "room", shapes: [box(452, 676, 505, 700)] },
      { id: "13", no: 13, name: "Washroom for physically challenged", level: "ground", tone: "room", shapes: [box(1398, 632, 1420, 656)] },
      { id: "14", no: 14, name: "Drivers' room", level: "ground", tone: "room", shapes: [box(590, 1212, 650, 1245)] },
      { id: "15", no: 15, name: "Substation", level: "ground", tone: "room", shapes: [{ points: p(1590, 760, 1642, 760, 1640, 856, 1518, 846, 1518, 812, 1590, 812) }] },
      { id: "16", no: 16, name: "Services", level: "ground", tone: "room", shapes: [box(460, 770, 492, 798), box(513, 736, 592, 766), box(518, 1145, 594, 1178), box(921, 558, 951, 624), box(1545, 560, 1579, 624), box(1362, 760, 1434, 836), box(1438, 760, 1516, 843)] },
    ],
    trees: [
      { level: "ground", line: p(440, 402, 560, 402), gap: 54, radius: 24 },
      { level: "ground", line: p(750, 402, 965, 402), gap: 54, radius: 24 },
      { level: "ground", line: p(1155, 402, 1375, 402), gap: 54, radius: 24 },
      { level: "ground", line: p(1585, 402, 1650, 402), gap: 54, radius: 24 },
      { level: "ground", line: p(355, 460, 318, 660), gap: 56, radius: 25 },
      { level: "ground", line: p(1700, 470, 1700, 735), gap: 54, radius: 25 },
      { level: "ground", line: p(285, 868, 262, 968), gap: 50, radius: 25 },
      { level: "ground", line: p(330, 1035, 326, 1270), gap: 54, radius: 25 },
      { level: "ground", line: p(350, 1300, 590, 1395, 700, 1430), gap: 52, radius: 25 },
      { level: "ground", line: p(1115, 878, 1645, 920), gap: 53, radius: 25 },
      { level: "ground", line: p(1088, 938, 965, 1340), gap: 54, radius: 25 },
      { level: "ground", line: p(765, 1450, 900, 1495), gap: 52, radius: 25 },
      { level: "deck", line: p(720, 770, 720, 1005), gap: 47, radius: 14 },
      { level: "deck", line: p(752, 760, 856, 760), gap: 34, radius: 14 },
      { level: "deck", line: p(864, 800, 864, 1010), gap: 38, radius: 13 },
      { level: "deck", line: p(740, 1042, 775, 1042), gap: 36, radius: 14 },
      { level: "deck", line: p(700, 1140, 775, 1140), gap: 34, radius: 14 },
      { level: "deck", line: p(697, 1238, 870, 1238), gap: 33, radius: 14 },
      { level: "deck", line: p(908, 1140, 890, 1225), gap: 36, radius: 14 },
      { level: "deck", line: p(1012, 838, 940, 1035), gap: 40, radius: 19 },
      { level: "deck", line: p(1060, 797, 1105, 805), gap: 44, radius: 18 },
      { level: "deck", line: p(1160, 806, 1630, 842), gap: 52, radius: 20 },
      { level: "deck", line: p(1236, 734, 1236, 795), gap: 30, radius: 13 },
      { level: "deck", line: p(1432, 734, 1432, 795), gap: 30, radius: 13 },
      { level: "deck", line: p(1636, 734, 1636, 795), gap: 30, radius: 13 },
    ],
  },
};
