// Name keyring: a test model for Plate Builder's OpenSCAD customiser.

/* [Text] */
// The name on the keyring
name = "Emma";
// Letter height in mm
text_size = 10; // [6:1:16]
// Font (any installed font name)
font = "Liberation Sans:style=Bold";

/* [Shape] */
// Base shape
shape = "rounded"; // [rounded:Rounded, pill:Pill, plain:Plain]
// Base thickness in mm
base = 3; // [2:0.5:5]
// Raised letters in mm
raise = 1.2; // [0.4:0.2:3]
// Hole for the ring
hole = true;

/* [Colours] */
base_colour = "Red"; // [Red, Blue, Green, Black, Purple]
text_colour = "White"; // [White, Yellow, Black]

/* [Hidden] */
$fn = 48;
pad = 4;

module label() text(name, size = text_size, font = font, halign = "center", valign = "center");
module outline() offset(r = pad) offset(delta = 0.01) label();
module body2d() {
  if (shape == "pill") hull() outline();
  else if (shape == "rounded") offset(r = 2) offset(r = -2) hull() outline();
  else outline();
}
w = len(name) * text_size * 0.75 + 2 * pad;

color(base_colour) difference() {
  union() {
    linear_extrude(base) body2d();
    if (hole) translate([-w / 2 - 2, 0, 0]) cylinder(h = base, r = 5);
  }
  if (hole) translate([-w / 2 - 2, 0, -1]) cylinder(h = base + 2, r = 2.5);
}
color(text_colour) translate([0, 0, base]) linear_extrude(raise) label();
