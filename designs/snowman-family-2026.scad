// Snowman family Christmas decoration
// A row of snowman heads in Santa hats (a name on each hat brim), a big green year,
// and a cloud-shaped base with the family name. Four colours: white, green, red, black.

/* [Family] */
// Names, separated by commas (one snowman each, left to right)
names = "Phil,Tracy,Ben,Rhys";
// Words on the base
family = "The Boorman Family";
// Year
year = "2026";

/* [Size] */
// Thickness (mm)
thickness = 4; // [3:0.5:6]
// How far faces and lettering stand up (mm)
raise = 0.6; // [0.4:0.2:1.2]
// Font for the names and family name
font = "Segoe Script:style=Bold";
// Font for the year
year_font = "Noto Sans:style=Bold";

/* [Hidden] */
$fn = 40;

function _trim(s, i = 0, j = -1) =
  let(e = j < 0 ? len(s) - 1 : j)
  i > e ? "" : s[i] == " " ? _trim(s, i + 1, e) : s[e] == " " ? _trim(s, i, e - 1) : _sub(s, i, e);
function _sub(s, a, b) = a > b ? "" : str(s[a], _sub(s, a + 1, b));
function _split(s, i = 0, cur = "", out = []) =
  i >= len(s) ? (len(_trim(cur)) ? concat(out, [_trim(cur)]) : out) :
  s[i] == "," ? _split(s, i + 1, "", len(_trim(cur)) ? concat(out, [_trim(cur)]) : out) :
  _split(s, i + 1, str(cur, s[i]), out);

list = _split(names);
n = max(1, min(6, len(list)));
R = 11;                      // head radius
GAP = 24;                    // head spacing
HY = 52;                     // head centre height
W = max(n * GAP + 8, 80);    // overall width
function hx(i) = (i - (n - 1) / 2) * GAP;

WHITE = [1, 1, 1]; GREEN = [0.1, 0.45, 0.2]; RED = [0.8, 0.12, 0.14]; BLACK = [0.1, 0.1, 0.1];

// ---- 2D shapes ----
module year2d() { translate([0, 14]) resize([W - 6, 33]) text(year, font = year_font, halign = "center", valign = "baseline"); }
module cloud2d() {
  offset(r = 3) offset(delta = -3) union() {
    translate([-W / 2, 0]) square([W, 17]);
    for (k = [0:5]) translate([-W / 2 + 6 + k * (W - 12) / 5, 2 + (k % 2) * 1.5]) circle(r = 6);
  }
}
module head2d(i) { translate([hx(i), HY]) circle(r = R); }
module hat2d(i) {
  translate([hx(i), HY]) {
    // dome over the top of the head, tip leaning to the right
    hull() { intersection() { translate([0, 3]) circle(r = R + 1.5); translate([-20, 6]) square([40, 20]); } translate([7, 22]) circle(r = 1.5); }
  }
}
module brim2d(i) { translate([hx(i), HY + 6]) offset(r = 3) square([2 * R + 1, 4], center = true); }
module pom2d(i) { translate([hx(i) + 8, HY + 23]) circle(r = 3.6); }
module flake2d() {
  translate([0, 14]) for (a = [0:60:300]) rotate(a) {
    translate([0, -0.8]) square([6.5, 1.6]);
    translate([4, 0]) rotate(45) translate([0, -0.6]) square([2.4, 1.2]);
    translate([4, 0]) rotate(-45) translate([0, -0.6]) square([2.4, 1.2]);
  }
}
module loop2d() { translate([0, HY + 30]) difference() { circle(r = 4.2); circle(r = 2.2); } }
module loop_stem2d() { translate([-1.5, HY + 18]) square([3, 10]); }

// raised details
module face2d(i) {
  translate([hx(i), HY]) {
    for (sx = [-1, 1]) translate([sx * 3.6, 0]) circle(r = 1.2);
    for (a = [-50:25:50]) translate([5.5 * sin(a), -3.5 - 3 * cos(a)]) circle(r = 0.7);
  }
}
module nose2d(i) { translate([hx(i), HY - 2.2]) polygon([[-0.2, 1.1], [-0.2, -1.1], [4.5, 0]]); }
module name2d(i) { translate([hx(i), HY + 6]) resize([min(2 * R - 1, len(list[i]) * 4.4), 0], auto = true) text(list[i], size = 4.5, font = font, halign = "center", valign = "center"); }
module family2d() { translate([0, 8]) resize([min(W - 14, len(family) * 4.6), 0], auto = true) text(family, size = 6, font = font, halign = "center", valign = "center"); }

module heads_all() { for (i = [0:n - 1]) head2d(i); }
module hats_all() { for (i = [0:n - 1]) hat2d(i); }
module brims_all() { for (i = [0:n - 1]) brim2d(i); }
module poms_all() { for (i = [0:n - 1]) pom2d(i); }

module white2d() {
  difference() {
    union() { cloud2d(); offset(r = 2.5) year2d(); heads_all(); brims_all(); poms_all(); offset(r = 1.2) hats_all(); }
    difference() { union() { year2d(); hats_all(); loop_stem2d(); } union() { heads_all(); brims_all(); poms_all(); } }
  }
}
module green2d() { difference() { year2d(); heads_all(); } }
module red2d() { difference() { union() { hats_all(); loop2d(); loop_stem2d(); } union() { brims_all(); poms_all(); } } }

// ---- solids, one per colour ----
color(WHITE) union() {
  linear_extrude(thickness) white2d();
  translate([0, 0, thickness]) linear_extrude(raise) intersection() { flake2d(); year2d(); }
}
color(GREEN) linear_extrude(thickness) green2d();
color(RED) union() {
  linear_extrude(thickness) red2d();
  translate([0, 0, thickness]) linear_extrude(raise) for (i = [0:n - 1]) nose2d(i);
}
color(BLACK) translate([0, 0, thickness]) linear_extrude(raise) union() {
  for (i = [0:n - 1]) { face2d(i); name2d(i); }
  family2d();
}
