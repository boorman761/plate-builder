// Uses the BOSL2 library and colours inside one solid (painted), and a bundled font.
include <BOSL2/std.scad>
/* [Options] */
word = "Hi";
font = "Pacifico";
union() {
  color("SkyBlue") cuboid([50, 25, 3], rounding = 4, edges = "Z", anchor = BOTTOM);
  color("Gold") up(2.5) linear_extrude(2) text(word, size = 12, font = font, halign = "center", valign = "center");
}
