// Family Christmas tree decoration
// A flat tree with one family name on each tier, a gold star with a hanging loop,
// red baubles, and a red banner with the family name and year.
// Four colours: green tree, white lettering, red baubles and banner, gold star.

/* [Family] */
// Names, separated by commas (one per tier, top tier first)
names = "Phil,Tracy,Rhys";
// Words on the banner
family = "The Boormans";
// Year on the banner
year = "2026";

/* [Size] */
// Width of the bottom of the tree (mm)
width = 90; // [60:5:140]
// Thickness of the tree (mm)
thickness = 3; // [2:0.5:5]
// How far the lettering stands up (mm)
raise = 0.8; // [0.4:0.2:1.6]
// Lettering font
font = "Noto Sans:style=Bold";

/* [Hidden] */
$fn = 48;

// ---- helpers ----
function _trim(s, i = 0, j = -1) =
  let(e = j < 0 ? len(s) - 1 : j)
  i > e ? "" :
  s[i] == " " ? _trim(s, i + 1, e) :
  s[e] == " " ? _trim(s, i, e - 1) :
  _sub(s, i, e);
function _sub(s, a, b) = a > b ? "" : str(s[a], _sub(s, a + 1, b));
function _split(s, i = 0, cur = "", out = []) =
  i >= len(s) ? (len(_trim(cur)) ? concat(out, [_trim(cur)]) : out) :
  s[i] == "," ? _split(s, i + 1, "", len(_trim(cur)) ? concat(out, [_trim(cur)]) : out) :
  _split(s, i + 1, str(cur, s[i]), out);

list = _split(names);
n = max(1, min(6, len(list)));
W = width;
TH = W * 0.36;               // height of one tier
H = TH * n * 0.78 + TH * 0.22; // tree height (tiers overlap)
G = [0.12, 0.48, 0.2];       // green
WHITE = [1, 1, 1];
RED = [0.78, 0.16, 0.16];
GOLD = [0.95, 0.76, 0.19];

// tier i (0 = top): its bottom edge, height and widths
function tbot(i) = H - TH - i * TH * 0.78;
function wbot(i) = W * (i + 1) / n;
function wtop(i) = i == 0 ? 0 : wbot(i - 1) * 0.42;
// width of tier i at height y
function wat(i, y) = let(f = (y - tbot(i)) / TH) wbot(i) + (wtop(i) - wbot(i)) * f;

module tier2d(i) {
  offset(r = 2) offset(delta = -2)
    polygon([[-wbot(i) / 2, tbot(i)], [wbot(i) / 2, tbot(i)], [wtop(i) / 2 + (i == 0 ? 0.01 : 0), tbot(i) + TH], [-wtop(i) / 2 - (i == 0 ? 0.01 : 0), tbot(i) + TH]]);
}
module star2d(r) {
  polygon([for (k = [0:9]) let(a = 90 + k * 36, rr = k % 2 ? r * 0.45 : r) [rr * cos(a), rr * sin(a)]]);
}

SR = W * 0.13;               // star size
SY = H + SR * 0.35;          // star centre
BH = W * 0.17;               // banner height
BW = W * 0.86;
BY = -BH * 0.55;             // banner centre

module banner2d() { offset(r = 3) square([BW - 6, BH - 6], center = true); }
module star_loop2d() {
  translate([0, SY]) star2d(SR);
  translate([0, SY + SR + 2.2]) difference() { circle(r = 4.2); circle(r = 2.2); }
}
module tree2d() {
  difference() {
    union() {
      for (i = [0:n - 1]) tier2d(i);
      translate([-W * 0.08, BY]) square([W * 0.16, -BY + TH * 0.2]); // trunk, hidden by the banner
    }
    star_loop2d();
    translate([0, BY]) banner2d();
  }
}

// name on tier i, sized to fit
module name2d(i) {
  y = tbot(i) + TH * (i == 0 ? 0.2 : 0.36);
  avail = wat(i, y + TH * (i == 0 ? 0.1 : 0.12)) * (i == 0 ? 0.9 : 0.78);
  s = min(TH * 0.3, avail / max(1, len(list[i]) * 0.66));
  translate([0, y]) text(list[i], size = s, font = font, halign = "center", valign = "baseline");
}
first_bauble = n > 1 ? 1 : 0;
module baubles2d() {
  for (i = [first_bauble:n - 1]) for (sx = [-1, 1]) translate([sx * (wbot(i) / 2 - 8), tbot(i) + 5]) circle(r = 2.4);
}
module banner_text2d() {
  t = str(family, "  ", year);
  s = min(BH * 0.45, BW * 0.8 / max(1, len(t) * 0.62));
  translate([0, BY]) text(t, size = s, font = font, halign = "center", valign = "center");
}

// ---- the solid parts, one per colour ----
color(G) linear_extrude(thickness) tree2d();
color(GOLD) linear_extrude(thickness) star_loop2d();
color(RED) union() {
  linear_extrude(thickness) translate([0, BY]) banner2d();
  translate([0, 0, thickness]) linear_extrude(raise) baubles2d();
}
color(WHITE) translate([0, 0, thickness]) linear_extrude(raise) union() {
  for (i = [0:n - 1]) name2d(i);
  banner_text2d();
}
