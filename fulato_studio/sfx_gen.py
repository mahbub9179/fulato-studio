"""More original sound effects, in categories, synthesised on this PC with FFmpeg (no samples, no downloads).

Each sound is (seconds, lavfi source). Families of recipes are varied by pitch, length and filter, and each
variant gets its own name, so every category has 30+ sounds. asset_packs.py makes a category when asked.
"""
from __future__ import annotations

CATS: dict[str, tuple[str, dict[str, tuple[float, str]]]] = {}


def _ev(expr: str, d: float) -> tuple[float, str]:
    return d, f"aevalsrc='{expr}':d={d}"


def _noise(d: float, color: str, chain: str, amp: float = 0.8) -> tuple[float, str]:
    return d, f"anoisesrc=d={d}:c={color}:a={amp},{chain}"


def _cat(key: str, label: str, items: dict[str, tuple[float, str]]) -> None:
    CATS[key] = (label, items)


# ── UI and clicks ────────────────────────────────────────────────────────────
ui: dict[str, tuple[float, str]] = {}
for name, f, dec in [("Soft tap", 900, 160), ("Hard tap", 1800, 260), ("Wood tap", 600, 120), ("Glass tap", 3200, 90), ("Key press", 2400, 300),
                     ("Mouse click", 3000, 400), ("Pen click", 4200, 350), ("Light switch", 1400, 220)]:
    ui[name] = _ev(f"0.8*(random(0)*2-1)*exp(-t*{dec * 2})+0.5*sin(2*PI*{f}*t)*exp(-t*{dec})", 0.12)
for name, f0, f1 in [("Toggle on", 700, 1100), ("Toggle off", 1100, 700), ("Select", 880, 1320), ("Back", 990, 660), ("Confirm", 784, 1175),
                     ("Cancel", 600, 400), ("Open menu", 520, 880), ("Close menu", 880, 520)]:
    ui[name] = _ev(f"0.5*sin(2*PI*{f0}*t)*exp(-t*28)*lt(t,0.07)+0.5*sin(2*PI*{f1}*(t-0.07))*exp(-(t-0.07)*22)*gte(t,0.07)", 0.3)
for name, f in [("Ping", 1568), ("Soft ping", 1046), ("High ping", 2093), ("Message", 1318), ("Alert", 1760), ("Reminder", 1174), ("Badge", 1480), ("Done", 1396)]:
    ui[name] = _ev(f"0.5*sin(2*PI*{f}*t)*exp(-t*5)+0.2*sin(2*PI*{f * 2}*t)*exp(-t*9)", 1.0)
for name, f, n in [("Pop small", 520, 30), ("Pop big", 260, 18), ("Bubble pop", 700, 26), ("Plop", 330, 16), ("Blip", 1400, 40), ("Bloop", 450, 20),
                   ("Tick", 2600, 80), ("Tock", 1200, 70)]:
    ui[name] = _ev(f"0.8*sin(2*PI*({f}+{f * 2}*exp(-t*{n}))*t)*exp(-t*{n * 0.8})", 0.3)
_cat("ui", "UI and clicks", ui)

# ── Whoosh and swipe ─────────────────────────────────────────────────────────
wh: dict[str, tuple[float, str]] = {}
for name, d, color, lo, hi in [("Fast whoosh", 0.45, "pink", 300, 4000), ("Slow whoosh", 1.4, "pink", 200, 3000), ("Air whoosh", 0.8, "white", 600, 6000),
                               ("Deep whoosh", 1.0, "brown", 80, 1500), ("Bright whoosh", 0.7, "white", 1500, 9000), ("Soft whoosh", 0.9, "pink", 250, 2200),
                               ("Wide whoosh", 1.1, "pink", 150, 7000), ("Short whoosh", 0.3, "white", 800, 6000)]:
    wh[name] = _noise(d, color, f"highpass=f={lo},lowpass=f={hi},afade=t=in:d={d * 0.45:.2f}:curve=exp,afade=t=out:st={d * 0.5:.2f}:d={d * 0.5:.2f},volume=2.5")
for name, d, f, w in [("Swipe left", 0.3, 2500, 1.2), ("Swipe right", 0.3, 3200, 1.2), ("Page turn", 0.4, 1800, 2), ("Card slide", 0.35, 4000, 1),
                      ("Paper swipe", 0.45, 2200, 2.5), ("Phone swipe", 0.25, 5000, 1), ("Slide in", 0.5, 1500, 1.5), ("Slide out", 0.5, 3500, 1.5)]:
    wh[name] = _noise(d, "white", f"bandpass=f={f}:width_type=o:w={w},afade=t=in:d={d * 0.35:.2f},afade=t=out:st={d * 0.4:.2f}:d={d * 0.6:.2f},volume=2")
for name, d, f0, k in [("Rise whoosh", 1.2, 200, 900), ("Fall whoosh", 1.2, 1600, -900), ("Spin", 0.9, 400, 600), ("Zoom in", 0.8, 300, 1200),
                       ("Zoom out", 0.8, 1500, -1100), ("Flyby", 1.5, 600, 300), ("Arrow", 0.5, 2500, -1600), ("Sword swing", 0.4, 900, 1800)]:
    wh[name] = _ev(f"0.35*(random(0)*2-1)*sin(PI*t/{d})*(0.6+0.4*sin(2*PI*({f0}*t+{k / 2}*t*t)/40))", d)
for name, d, trem in [("Transition 1", 0.9, 9), ("Transition 2", 1.1, 14), ("Transition 3", 0.7, 20), ("Transition 4", 1.3, 6),
                      ("Transition 5", 0.6, 25), ("Transition 6", 1.0, 11), ("Transition 7", 0.8, 17), ("Transition 8", 1.2, 8)]:
    wh[name] = _noise(d, "pink", f"bandpass=f=1800:width_type=o:w=3,tremolo=f={trem}:d=0.5,afade=t=in:d={d / 2:.2f}:curve=exp,afade=t=out:st={d / 2:.2f}:d={d / 2:.2f},volume=3")
_cat("whoosh", "Whoosh and swipe", wh)

# ── Hits and impacts ─────────────────────────────────────────────────────────
hit: dict[str, tuple[float, str]] = {}
for name, f, sweep, dec, d in [("Kick", 50, 110, 8, 0.6), ("Deep boom", 36, 70, 2, 2.0), ("Thud", 70, 90, 10, 0.5), ("Body hit", 90, 150, 14, 0.4),
                               ("Earth shake", 30, 40, 1.4, 2.5), ("Cinematic hit", 44, 120, 2.5, 2.2), ("Trailer boom", 32, 90, 1.8, 2.6), ("Low punch", 60, 140, 9, 0.6)]:
    hit[name] = _ev(f"0.9*sin(2*PI*({f}+{sweep}*exp(-t*18))*t)*exp(-t*{dec})+0.35*(random(0)*2-1)*exp(-t*40)", d)
for name, f, dec in [("Punch", 120, 18), ("Slap", 900, 40), ("Smack", 600, 30), ("Knock", 300, 25), ("Door knock", 220, 22), ("Table hit", 180, 20),
                     ("Metal clang", 1400, 6), ("Pipe hit", 800, 5)]:
    hit[name] = _ev(f"0.7*(random(0)*2-1)*exp(-t*{dec * 1.6})+0.6*sin(2*PI*{f}*t)*exp(-t*{dec / 2})", 0.8)
for name, a, b in [("Glass break", 4000, 7000), ("Crash", 1500, 5000), ("Shatter", 3000, 9000), ("Crunch", 800, 3000), ("Wood break", 400, 2400),
                   ("Rock smash", 300, 1800), ("Ice crack", 2500, 8000), ("Snap", 1200, 6000)]:
    hit[name] = _noise(0.9, "white", f"bandpass=f={(a + b) // 2}:width_type=h:w={b - a},afade=t=out:st=0.02:d=0.85:curve=exp,volume=2.5")
for name, n in [("Double hit", 2), ("Triple hit", 3), ("Drum fill", 6), ("Heavy steps", 4), ("Stomp", 2), ("Rumble", 12), ("Hammer", 3), ("Bounce hits", 5)]:
    hit[name] = _ev(f"0.85*sin(2*PI*(60+80*exp(-mod(t,{1 / n:.3f})*25))*t)*exp(-mod(t,{1 / n:.3f})*12)", 1.0)
_cat("impact", "Hits and impacts", hit)

# ── Cartoon ──────────────────────────────────────────────────────────────────
ct: dict[str, tuple[float, str]] = {}
for name, f, wob, d in [("Spring", 220, 9, 0.9), ("Big spring", 140, 6, 1.2), ("Tiny spring", 420, 14, 0.6), ("Jaw harp", 180, 11, 1.0),
                        ("Wobble", 300, 5, 1.0), ("Bounce", 260, 8, 0.7), ("Jelly", 200, 4, 1.1), ("Rubber band", 360, 18, 0.6)]:
    ct[name] = _ev(f"0.6*sin(2*PI*({f}+{f * 0.5}*sin(2*PI*{wob}*t)*exp(-t*3))*t)*exp(-t*4)", d)
for name, a, b, d in [("Slide up", 300, 1500, 0.8), ("Slide down", 1500, 300, 0.8), ("Fall", 1800, 150, 1.4), ("Jump", 250, 900, 0.4),
                      ("Climb", 200, 700, 1.2), ("Zip up", 400, 2500, 0.35), ("Zip down", 2500, 400, 0.35), ("Squeak", 1800, 2600, 0.25)]:
    ct[name] = _ev(f"0.45*sin(2*PI*({a}*t+({b}-{a})*t*t/(2*{d})))*min(1,t*30)*(1-t/{d})", d)
for name, f, d in [("Honk", 320, 0.5), ("Clown horn", 520, 0.6), ("Duck", 700, 0.3), ("Bike bell", 2200, 0.8), ("Whistle", 2400, 0.6),
                   ("Kazoo", 400, 0.7), ("Toy horn", 640, 0.4), ("Bulb horn", 450, 0.35)]:
    ct[name] = _ev(f"0.4*sgn(sin(2*PI*{f}*t))*(0.6+0.4*sin(2*PI*30*t))*min(1,t*40)*(1-t/{d})", d)
for name, a, b in [("Sad trombone", 300, 220), ("Wah wah", 260, 180), ("Uh oh", 500, 380), ("Tada small", 523, 784), ("Surprise", 400, 900),
                   ("Oops", 600, 420), ("Yay", 660, 990), ("Huh", 330, 440)]:
    ct[name] = _ev(f"0.4*sin(2*PI*{a}*t)*lt(t,0.35)*(0.7+0.3*sin(2*PI*6*t))+0.4*sin(2*PI*{b}*(t-0.4))*gte(t,0.4)*exp(-(t-0.4)*2.5)*(0.7+0.3*sin(2*PI*6*t))", 1.4)
_cat("cartoon", "Cartoon", ct)

# ── Game and retro ───────────────────────────────────────────────────────────
gm: dict[str, tuple[float, str]] = {}
for name, a, b, d in [("Jump 8-bit", 300, 900, 0.25), ("Power up", 200, 1600, 0.9), ("Power down", 1600, 200, 0.9), ("Shoot", 1800, 200, 0.2),
                      ("Hurt", 600, 150, 0.3), ("Dash", 400, 1200, 0.2), ("Warp", 100, 2000, 1.2), ("Fall 8-bit", 1200, 100, 0.8)]:
    gm[name] = _ev(f"0.4*sgn(sin(2*PI*({a}*t+({b}-{a})*t*t/(2*{d}))))*(1-t/{d})", d)
for name, notes in [("Coin 8-bit", [988, 1319]), ("Gem", [1319, 1760, 2093]), ("Level done", [523, 659, 784, 1047]), ("Game over", [392, 330, 262, 196]),
                    ("Extra life", [659, 784, 1319, 1047, 1175, 1568]), ("Unlock", [784, 1175]), ("Menu move", [1047]), ("Menu pick", [784, 1568])]:
    step = 0.09
    terms = "+".join(f"sgn(sin(2*PI*{f}*t))*gte(t,{i * step:.2f})*lt(t,{(i + 1) * step:.2f})" for i, f in enumerate(notes))
    last = len(notes) * step
    gm[name] = _ev(f"0.35*({terms}+sgn(sin(2*PI*{notes[-1]}*t))*gte(t,{last:.2f})*exp(-(t-{last:.2f})*8))", round(last + 0.4, 2))
for name, f, rate in [("Laser 8-bit", 1500, 30), ("Blaster", 900, 18), ("Zap", 2200, 45), ("Beam", 600, 8), ("Charge", 300, 3), ("Alarm 8-bit", 880, 4),
                      ("Siren 8-bit", 700, 2), ("Engine 8-bit", 110, 25)]:
    gm[name] = _ev(f"0.35*sgn(sin(2*PI*{f}*t*(1+0.3*sin(2*PI*{rate}*t))))*min(1,t*30)*(1-t/1.0)", 1.0)
for name, f in [("Explosion 8-bit", 0), ("Hit 8-bit", 1), ("Break 8-bit", 2), ("Thunder 8-bit", 3), ("Crush", 4), ("Burst", 5), ("Static", 6), ("Noise hit", 7)]:
    d = 0.4 + 0.15 * f
    gm[name] = _ev(f"0.6*(2*lt(random(0),0.5)-1)*lt(mod(t,{0.002 + f * 0.0012:.4f}),{0.001 + f * 0.0006:.4f})*exp(-t*{6 - f * 0.4:.1f})", round(d, 2))
_cat("game", "Game and retro", gm)

# ── Nature and weather ───────────────────────────────────────────────────────
nt: dict[str, tuple[float, str]] = {}
for name, d, color, lo, hi, trem in [("Light rain", 6, "pink", 1200, 9000, 0), ("Heavy rain", 6, "white", 400, 7000, 0), ("Rain on roof", 6, "pink", 600, 5000, 0),
                                     ("Drizzle", 6, "white", 2500, 10000, 0), ("Storm", 6, "brown", 60, 2500, 0.3), ("Waterfall", 6, "pink", 200, 6000, 0),
                                     ("Stream", 6, "pink", 800, 5000, 3), ("Waves", 8, "brown", 100, 2000, 0.12)]:
    tr = f",tremolo=f={trem}:d=0.7" if trem else ""
    nt[name] = _noise(d, color, f"highpass=f={lo},lowpass=f={hi}{tr},afade=t=in:d=1,afade=t=out:st={d - 1}:d=1,volume=2")
for name, d, hi, trem in [("Soft wind", 6, 700, 0.3), ("Strong wind", 6, 1800, 0.5), ("Howling wind", 6, 1200, 0.2), ("Breeze", 6, 900, 0.4),
                          ("Desert wind", 6, 2400, 0.25), ("Cave air", 6, 400, 0.15), ("Mountain wind", 6, 1500, 0.35), ("Night air", 6, 600, 0.2)]:
    nt[name] = _noise(d, "brown", f"lowpass=f={hi},tremolo=f={trem}:d=0.7,afade=t=in:d=1.2,afade=t=out:st={d - 1.2}:d=1.2,volume=2.5")
for name, f, rate in [("Crickets", 4200, 28), ("Night insects", 5200, 40), ("Cicada", 6000, 70), ("Frog", 300, 6), ("Bird chirp", 3200, 12),
                      ("Small bird", 4200, 18), ("Owl", 420, 1.2), ("Bees", 230, 60)]:
    nt[name] = _ev(f"0.3*sin(2*PI*{f}*t*(1+0.02*sin(2*PI*{rate}*t)))*(0.5+0.5*sgn(sin(2*PI*{rate / 8:.2f}*t)))*(0.6+0.4*sin(2*PI*{rate}*t))", 4.0)
for name, f, d in [("Thunder", 40, 4), ("Far thunder", 30, 5), ("Thunder crack", 60, 3), ("Rolling thunder", 35, 6), ("Fire crackle", 0, 5),
                   ("Campfire", 0, 6), ("Footsteps grass", 0, 4), ("Footsteps gravel", 0, 4)]:
    if f:
        nt[name] = _noise(d, "brown", f"lowpass=f={f * 8},afade=t=in:d=0.05,afade=t=out:st=0.3:d={d - 0.3}:curve=exp,volume=4")
    else:
        nt[name] = _ev(f"0.6*(random(0)*2-1)*exp(-mod(t,{0.07 if 'Fire' in name or 'Camp' in name else 0.5:.2f})*{90 if 'Fire' in name or 'Camp' in name else 30})*lt(random(0),0.9)", d)
_cat("nature", "Nature and weather", nt)

# ── Sci-fi and tech ──────────────────────────────────────────────────────────
sf: dict[str, tuple[float, str]] = {}
for name, f, rate, d in [("Beep", 1000, 0, 0.2), ("Double beep", 1200, 8, 0.4), ("Scanner", 1600, 14, 1.5), ("Radar", 900, 1, 2.0), ("Robot talk", 300, 22, 1.2),
                         ("Computer", 2000, 16, 1.5), ("Data", 2600, 30, 1.0), ("Heart monitor", 1000, 1, 3.0)]:
    gate = f"*gte(sin(2*PI*{rate}*t),0)" if rate else ""
    sf[name] = _ev(f"0.35*sin(2*PI*{f}*t*(1+0.2*lt(mod(t,0.3),0.15)*{1 if 'Robot' in name or 'Data' in name else 0})){gate}", d)
for name, a, b, d in [("Teleport", 200, 3000, 1.2), ("Power on", 60, 600, 1.5), ("Power off", 600, 40, 1.5), ("Laser beam", 3000, 300, 0.6),
                      ("Hyperspace", 80, 1500, 2.5), ("Shield", 400, 800, 1.0), ("Warp drive", 50, 400, 2.0), ("Sci-fi door", 300, 900, 0.7)]:
    sf[name] = _ev(f"0.35*sin(2*PI*({a}*t+({b}-{a})*t*t/(2*{d})))*(0.7+0.3*sin(2*PI*30*t))*min(1,t*10)*(1-t/{d})", d)
for name, f, d in [("Hum", 60, 4), ("Engine room", 45, 5), ("Spaceship", 55, 5), ("Generator", 100, 4), ("Server room", 120, 5),
                   ("Electric buzz", 120, 2), ("Neon hum", 100, 3), ("Force field", 220, 3)]:
    sf[name] = _ev(f"0.3*(sin(2*PI*{f}*t)+0.5*sin(2*PI*{f * 2}*t)+0.25*sin(2*PI*{f * 3}*t))*(0.8+0.2*sin(2*PI*0.5*t))+0.05*(random(0)*2-1)", d)
for name, f, n in [("Glitch hit", 400, 6), ("Digital error", 200, 10), ("Static burst", 0, 0), ("Data glitch", 900, 14), ("Bit crush", 300, 20),
                   ("Signal lost", 1200, 4), ("Interference", 700, 8), ("Corrupt", 150, 12)]:
    sf[name] = _ev(f"0.45*sgn(sin(2*PI*({f}+{f}*floor(random(0)*4)/2)*t))*lt(mod(t,0.06),{0.02 + n * 0.002:.3f})" if f else "0.5*(random(0)*2-1)*exp(-t*3)", 0.8)
_cat("scifi", "Sci-fi and tech", sf)

# ── Musical stings ───────────────────────────────────────────────────────────
mu: dict[str, tuple[float, str]] = {}
CH = {"Major": [0, 4, 7], "Minor": [0, 3, 7], "Sus": [0, 5, 7], "Seventh": [0, 4, 7, 11]}
for i, (name, root, kind, tone) in enumerate([("Happy chord", 60, "Major", "bell"), ("Sad chord", 57, "Minor", "keys"), ("Dream chord", 64, "Seventh", "pad"),
                                              ("Open chord", 62, "Sus", "pad"), ("Bright chord", 67, "Major", "bell"), ("Dark chord", 50, "Minor", "pad"),
                                              ("Soft chord", 65, "Seventh", "keys"), ("Hero chord", 55, "Major", "pad")]):
    fs = [440 * 2 ** ((root + s - 69) / 12) for s in CH[kind]]
    dec = 1.5 if tone == "bell" else 0.8 if tone == "pad" else 2.2
    mu[name] = _ev("+".join(f"0.18*sin(2*PI*{f:.2f}*t)*exp(-t*{dec})" for f in fs), 2.5)
for name, root, minor, up in [("Arp up", 60, False, True), ("Arp down", 72, False, False), ("Minor arp", 57, True, True), ("Magic arp", 64, False, True),
                              ("Falling arp", 69, True, False), ("Harp up", 55, False, True), ("Harp down", 67, False, False), ("Sparkle", 76, False, True)]:
    sc = [0, 3, 7, 12, 15] if minor else [0, 4, 7, 12, 16]
    sc = sc if up else sc[::-1]
    step = 0.08
    terms = "+".join(f"0.3*sin(2*PI*{440 * 2 ** ((root + s - 69) / 12):.2f}*(t-{i * step:.2f}))*gte(t,{i * step:.2f})*exp(-(t-{i * step:.2f})*5)" for i, s in enumerate(sc))
    mu[name] = _ev(terms, 1.6)
for name, f, d in [("Chime", 1568, 2.5), ("Small bell", 2093, 1.8), ("Big bell", 392, 4.0), ("Gong", 110, 5.0), ("Singing bowl", 523, 5.0),
                   ("Triangle", 3136, 2.5), ("Music box", 1760, 1.5), ("Glockenspiel", 2637, 1.5)]:
    mu[name] = _ev(f"0.4*sin(2*PI*{f}*t)*exp(-t*{6 / d:.2f})+0.2*sin(2*PI*{f * 2.76:.1f}*t)*exp(-t*{12 / d:.2f})+0.1*sin(2*PI*{f * 5.4:.1f}*t)*exp(-t*{20 / d:.2f})", d)
for name, notes in [("Ta-da big", [523, 659, 784, 1047]), ("Win", [784, 988, 1175, 1568]), ("Fail", [392, 370, 349, 330]), ("Question", [523, 587, 659]),
                    ("Reveal", [392, 523, 659, 784]), ("Suspense", [262, 277, 262, 277]), ("Intro sting", [440, 554, 659]), ("Outro sting", [659, 554, 440])]:
    step = 0.15
    terms = "+".join(f"0.3*sin(2*PI*{f}*(t-{i * step:.2f}))*gte(t,{i * step:.2f})*exp(-(t-{i * step:.2f})*{3 if i == len(notes) - 1 else 7})" for i, f in enumerate(notes))
    mu[name] = _ev(terms, round(len(notes) * step + 1.2, 2))
_cat("musical", "Musical stings", mu)
