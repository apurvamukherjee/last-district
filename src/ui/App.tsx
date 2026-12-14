import { useEffect, useRef, useState } from 'preact/hooks';
import {
  bag,
  debug,
  debugOn,
  errorText,
  hasSave,
  hitMarker,
  hud,
  locked,
  panel,
  results,
  screen,
  settings,
  subtitles,
  toast,
  type Settings,
} from './state';

export interface UiActions {
  newGame(): void;
  continueGame(): void;
  resume(): void;
  restartCheckpoint(): void;
  save(): Promise<string>;
  quit(): void;
  applySettings(s: Settings): void;
  useItem(id: string): void;
  buyItem(id: string): void;
  sellItem(id: string): void;
  closeBag(): void;
  closeMap(): void;
  /** After the chapter: back on the street with the city open. */
  freeRoam(): void;
  /** Draws the minimap into the HUD's canvas, or the full map into the map screen's. */
  drawMap(canvas: HTMLCanvasElement, full: boolean): void;
  /** Click on the full map: sets a waypoint there, or clears it when clicked again. */
  mapClick(canvas: HTMLCanvasElement, clientX: number, clientY: number): void;
}

export function App({ actions }: { actions: UiActions }) {
  const s = screen.value;
  return (
    <div class="ui">
      {(s === 'playing' || s === 'paused' || s === 'bag') && <Hud actions={actions} />}
      {s === 'playing' && !locked.value && (
        <div class="click-to-play" onClick={() => actions.resume()}>
          Click to take control
        </div>
      )}
      <Subtitles />
      <Toast />
      {s === 'loading' && <Loading />}
      {s === 'menu' && <MainMenu actions={actions} />}
      {s === 'paused' && <PauseMenu actions={actions} />}
      {s === 'bag' && <BagScreen actions={actions} />}
      {s === 'map' && <MapScreen actions={actions} />}
      {s === 'dead' && <DeathScreen actions={actions} />}
      {s === 'complete' && <Results actions={actions} />}
      {s === 'error' && <ErrorScreen />}
      {panel.value === 'controls' && <Controls />}
      {panel.value === 'settings' && <SettingsPanel actions={actions} />}
      {debugOn.value && <Debug />}
    </div>
  );
}

function Loading() {
  return (
    <div class="screen center">
      <div class="title small">LAST DISTRICT</div>
      <div class="muted blink">Loading Kettle Row…</div>
    </div>
  );
}

function MainMenu({ actions }: { actions: UiActions }) {
  return (
    <div class="screen menu">
      <div class="menu-col">
        <div class="kicker">PORT CALDER · WINTER 1994</div>
        <div class="title">LAST DISTRICT</div>
        <div class="tagline">The lights went out on Kettle Row three nights ago. Nobody says why.</div>
        <nav class="buttons">
          {hasSave.value && <Btn onClick={actions.continueGame}>Continue</Btn>}
          <Btn onClick={actions.newGame}>New game</Btn>
          <Btn onClick={() => (panel.value = 'controls')}>Controls</Btn>
          <Btn onClick={() => (panel.value = 'settings')}>Settings</Btn>
        </nav>
        <div class="fine">Phase 2 build · Kettle Row district · Chapter 1</div>
      </div>
    </div>
  );
}

function PauseMenu({ actions }: { actions: UiActions }) {
  const [msg, setMsg] = useState('');
  return (
    <div class="screen dim">
      <div class="panel-box">
        <div class="heading">PAUSED</div>
        <nav class="buttons">
          <Btn onClick={actions.resume}>Resume</Btn>
          <Btn onClick={async () => setMsg(await actions.save())}>Save game</Btn>
          <Btn onClick={actions.restartCheckpoint}>Restart from checkpoint</Btn>
          <Btn onClick={() => (panel.value = 'controls')}>Controls</Btn>
          <Btn onClick={() => (panel.value = 'settings')}>Settings</Btn>
          <Btn onClick={actions.quit}>Quit to menu</Btn>
        </nav>
        {msg && <div class="muted">{msg}</div>}
      </div>
    </div>
  );
}

function DeathScreen({ actions }: { actions: UiActions }) {
  return (
    <div class="screen dead">
      <div class="panel-box">
        <div class="heading red">YOU DIDN'T MAKE IT</div>
        <nav class="buttons">
          <Btn onClick={actions.restartCheckpoint}>Try again from checkpoint</Btn>
          <Btn onClick={actions.quit}>Quit to menu</Btn>
        </nav>
      </div>
    </div>
  );
}

function Results({ actions }: { actions: UiActions }) {
  const r = results.value;
  if (!r) return null;
  const mm = Math.floor(r.time / 60);
  const ss = Math.floor(r.time % 60).toString().padStart(2, '0');
  return (
    <div class="screen dim">
      <div class="panel-box wide">
        <div class="kicker">CHAPTER 1 COMPLETE</div>
        <div class="heading">Brownout</div>
        <div class="muted">Tomas went down into the metro on a Kestrel job and never came back up. Chapter 2 follows him under Kettle Row.</div>
        <table class="stats">
          <tbody>
            <tr><td>Time</td><td>{mm}:{ss}</td></tr>
            <tr><td>Accuracy</td><td>{Math.round(r.accuracy * 100)}%</td></tr>
            <tr><td>Headshots</td><td>{r.headshots}</td></tr>
            <tr><td>Crew stopped</td><td>{r.kills}</td></tr>
            <tr><td>Damage taken</td><td>{Math.round(r.damage)}</td></tr>
          </tbody>
        </table>
        <nav class="buttons">
          <Btn onClick={actions.freeRoam}>Keep exploring the city</Btn>
          <Btn onClick={actions.newGame}>Play again</Btn>
          <Btn onClick={actions.quit}>Main menu</Btn>
        </nav>
      </div>
    </div>
  );
}

function ErrorScreen() {
  return (
    <div class="screen center">
      <div class="heading red">This browser couldn't start the game</div>
      <div class="muted pre">{errorText.value}</div>
    </div>
  );
}

function Controls() {
  const rows: [string, string, string][] = [
    ['Move', 'W A S D', 'Left stick'],
    ['Look', 'Mouse', 'Right stick'],
    ['Sprint', 'Shift', 'Left stick click'],
    ['Crouch', 'C or Ctrl', 'B'],
    ['Jump', 'Space', 'A'],
    ['Aim', 'Right mouse', 'Left trigger'],
    ['Fire / swing', 'Left mouse', 'Right trigger'],
    ['Reload', 'R', 'Right bumper'],
    ['Use (hold for switches)', 'E', 'X'],
    ['Handguns / shotgun / melee', '1 / 2 / 3, or Q to cycle', 'Y'],
    ['Block (melee)', 'Right mouse', 'Left trigger'],
    ['Dodge', 'V or Alt', 'Right stick click'],
    ['Use a medkit', 'H', 'Left bumper'],
    ['Eat, drink or bandage', 'G', 'D-pad down'],
    ['Bag', 'Tab', 'View'],
    ['Map', 'M', 'Touchpad'],
    ['Pause', 'Esc', 'Start'],
    ['Performance overlay', 'F3', ''],
  ];
  return (
    <div class="screen dim" onClick={() => (panel.value = null)}>
      <div class="panel-box wide" onClick={(e) => e.stopPropagation()}>
        <div class="heading">Controls</div>
        <table class="stats controls">
          <thead>
            <tr><td></td><td>Keyboard and mouse</td><td>Controller</td></tr>
          </thead>
          <tbody>
            {rows.map(([a, k, g]) => (
              <tr key={a}><td>{a}</td><td>{k}</td><td>{g}</td></tr>
            ))}
          </tbody>
        </table>
        <Btn onClick={() => (panel.value = null)}>Back</Btn>
      </div>
    </div>
  );
}

function SettingsPanel({ actions }: { actions: UiActions }) {
  const s = settings.value;
  const set = (patch: Partial<Settings>) => actions.applySettings({ ...s, ...patch });
  return (
    <div class="screen dim" onClick={() => (panel.value = null)}>
      <div class="panel-box wide" onClick={(e) => e.stopPropagation()}>
        <div class="heading">Settings</div>
        <label class="row">
          <span>Mouse sensitivity</span>
          <input type="range" min={0.3} max={3} step={0.05} value={s.sensitivity} onInput={(e) => set({ sensitivity: +(e.target as HTMLInputElement).value })} />
          <span class="val">{s.sensitivity.toFixed(2)}</span>
        </label>
        <label class="row">
          <span>Invert look up and down</span>
          <input type="checkbox" checked={s.invertY} onChange={(e) => set({ invertY: (e.target as HTMLInputElement).checked })} />
        </label>
        <label class="row">
          <span>Volume</span>
          <input type="range" min={0} max={1} step={0.05} value={s.volume} onInput={(e) => set({ volume: +(e.target as HTMLInputElement).value })} />
          <span class="val">{Math.round(s.volume * 100)}</span>
        </label>
        <div class="row">
          <span>Graphics</span>
          <Seg options={['low', 'medium', 'high']} value={s.quality} onPick={(q) => set({ quality: q as Settings['quality'] })} />
        </div>
        <div class="row">
          <span>Difficulty (next new game)</span>
          <Seg options={['easy', 'normal', 'hard']} value={s.difficulty} onPick={(d) => set({ difficulty: d as Settings['difficulty'] })} />
        </div>
        <Btn onClick={() => (panel.value = null)}>Back</Btn>
      </div>
    </div>
  );
}

function Seg({ options, value, onPick }: { options: string[]; value: string; onPick: (v: string) => void }) {
  return (
    <span class="seg">
      {options.map((o) => (
        <button key={o} class={o === value ? 'on' : ''} onClick={() => onPick(o)}>
          {o}
        </button>
      ))}
    </span>
  );
}

function Btn({ onClick, children }: { onClick: () => void; children: preact.ComponentChildren }) {
  return (
    <button class="btn" onClick={onClick}>
      {children}
    </button>
  );
}

function Minimap({ actions }: { actions: UiActions }) {
  const ref = useRef<HTMLCanvasElement>(null);
  // Redrawn with every HUD update.
  const h = hud.value;
  useEffect(() => {
    if (ref.current) actions.drawMap(ref.current, false);
  }, [h]);
  return <canvas ref={ref} class="minimap" width={360} height={360} />;
}

function MapScreen({ actions }: { actions: UiActions }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const draw = () => {
      const c = ref.current;
      if (!c) return;
      const r = c.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      c.width = Math.round(r.width * dpr);
      c.height = Math.round(r.height * dpr);
      actions.drawMap(c, true);
    };
    draw();
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape' || e.code === 'KeyM') {
        e.preventDefault();
        actions.closeMap();
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', draw);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', draw);
    };
  }, []);
  return (
    <div class="screen dim map-screen">
      <div class="map-head">
        <div class="kicker">KETTLE ROW · PORT CALDER</div>
        <div class="muted">M or Esc to close</div>
      </div>
      <canvas
        ref={ref}
        class="map-canvas"
        onClick={(e) => {
          if (!ref.current) return;
          actions.mapClick(ref.current, e.clientX, e.clientY);
          actions.drawMap(ref.current, true);
        }}
      />
      <div class="map-key">
        <span><i class="k-you" /> You</span>
        <span><i class="k-obj" /> Objective</span>
        <span><i class="k-shop" /> Shop</span>
        <span><i class="k-metro" /> Metro</span>
        <span><i class="k-job" /> Side job</span>
        <span><i class="k-offer" /> Job offered</span>
        <span><i class="k-threat" /> Hunting you</span>
        <span><i class="k-way" /> Waypoint (click the map)</span>
      </div>
      <button class="btn map-close" onClick={actions.closeMap}>Back to the street</button>
    </div>
  );
}

function Hud({ actions }: { actions: UiActions }) {
  const h = hud.value;
  if (!h) return null;
  const marker = h.marker;
  return (
    <div class="hud">
      <Minimap actions={actions} />
      <div class={`vitals ${h.lowHealth ? 'low' : ''}`}>
        <Bar label="HEALTH" value={h.health} cls="hp" />
        <Bar label="STAMINA" value={h.stamina} cls="st" />
        <Bar label="FOOD" value={h.hunger} cls={`need ${h.hunger < 20 ? 'warn' : ''}`} />
        <Bar label="WATER" value={h.thirst} cls={`need ${h.thirst < 20 ? 'warn' : ''}`} />
        <div class="meds">
          MEDKITS {h.medkits}{h.healing ? ' · HEALING' : ''} · ${h.cash}
        </div>
        {h.bleeding && <div class="bleed blink">BLEEDING</div>}
      </div>
      {h.weapon && (
        <div class="weapon">
          <div class="wname">{h.weaponName}</div>
          {!h.gun && h.blocking && <div class="ammo small">GUARD UP</div>}
          {h.gun && (
            <div class="ammo">
              {h.reloading ? <span class="blink">RELOADING</span> : <><b>{h.mag}</b> / {h.reserve}</>}
            </div>
          )}
        </div>
      )}
      <div class="clock">
        <b>{h.clock}</b> {h.weather}
      </div>
      {h.wanted > 0 && (
        <div class={`wanted ${h.searching ? 'searching' : ''}`}>
          {[1, 2, 3].map((i) => (
            <span key={i} class={i <= h.wanted ? 'on' : ''}>★</span>
          ))}
          <div class="wlabel">{h.searching ? 'SEARCHING' : 'WANTED'}</div>
        </div>
      )}
      {h.car && (
        <div class="speedo">
          <div class="kicker">{h.car.name.toUpperCase()}</div>
          <div class="kmh">
            <b>{h.car.kmh}</b> km/h
          </div>
          <div class="bar carhp">
            <div style={{ width: `${Math.max(0, Math.round(h.car.health))}%` }} />
          </div>
          {h.car.tyres && <div class="warn blink">TYRES BLOWN</div>}
        </div>
      )}
      <div class="objective">
        <div class="kicker">{h.mission ? h.mission.toUpperCase() : 'OBJECTIVE'}</div>
        <div>{h.objective}</div>
        {h.jobs.map((j) => (
          <div class="job" key={j.title}>
            <div class="kicker">JOB · {j.title.toUpperCase()}</div>
            <div>{j.objective}</div>
          </div>
        ))}
      </div>
      {h.weapon !== null && <Crosshair spread={h.spread} aiming={h.aiming} melee={!h.gun} />}
      <HitMarker />
      {marker && (
        <div class={`marker ${marker.onScreen ? '' : 'edge'}`} style={{ left: `${marker.x}px`, top: `${marker.y}px` }}>
          <div class="diamond" />
          <div class="mdist">{Math.round(marker.dist)} m</div>
        </div>
      )}
      {h.carPrompt && (
        <div class={`prompt car ${h.prompt ? 'second' : ''}`}>
          <span class="key">F</span> {h.carPrompt}
        </div>
      )}
      {h.prompt && (
        <div class="prompt">
          <span class="key">E</span> {h.prompt.hold ? 'Hold to ' : ''}
          {h.prompt.text}
          {h.prompt.hold && h.prompt.progress > 0 && (
            <div class="hold"><div style={{ width: `${Math.round(h.prompt.progress * 100)}%` }} /></div>
          )}
        </div>
      )}
    </div>
  );
}

function BagScreen({ actions }: { actions: UiActions }) {
  const b = bag.value;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape' || e.code === 'Tab') {
        e.preventDefault();
        actions.closeBag();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  if (!b) return null;
  return (
    <div class="screen dim">
      <div class={`panel-box bag ${b.shop ? 'wide' : ''}`}>
        <div class="bag-head">
          <div class="heading">{b.shop ? b.shop.name : 'Bag'}</div>
          <div class="bag-sum">
            ${b.cash} · {b.weight.toFixed(1)} / {b.limit} kg
          </div>
        </div>
        <div class="bag-needs">
          <Bar label="FOOD" value={b.hunger} cls="need" />
          <Bar label="WATER" value={b.thirst} cls="need" />
          {b.bleeding && <div class="bleed">BLEEDING</div>}
        </div>
        <div class="bag-cols">
          <div class="bag-col">
            {b.shop && <div class="kicker">YOURS · THEY PAY</div>}
            {b.rows.length === 0 && <div class="muted">Nothing but lint.</div>}
            {b.rows.map((r) => (
              <div class="bag-row" key={r.id}>
                <div class="bag-name">
                  {r.name} {r.n > 1 && <span class="muted">×{r.n}</span>}
                  <div class="bag-detail">{r.detail}</div>
                </div>
                {r.usable && <button class="mini" onClick={() => actions.useItem(r.id)}>Use</button>}
                {b.shop && <button class="mini" onClick={() => actions.sellItem(r.id)}>Sell ${r.price}</button>}
              </div>
            ))}
          </div>
          {b.shop && (
            <div class="bag-col">
              <div class="kicker">FOR SALE</div>
              {b.shop.stock.map((r) => (
                <div class="bag-row" key={r.id}>
                  <div class="bag-name">
                    {r.name}
                    <div class="bag-detail">{r.detail}</div>
                  </div>
                  <button class="mini" disabled={b.cash < r.price} onClick={() => actions.buyItem(r.id)}>
                    Buy ${r.price}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
        <div class="muted bag-msg">{b.message || ' '}</div>
        <Btn onClick={actions.closeBag}>Back to the street</Btn>
      </div>
    </div>
  );
}

function Bar({ label, value, cls }: { label: string; value: number; cls: string }) {
  return (
    <div class={`bar ${cls}`}>
      <span>{label}</span>
      <div class="track"><div class="fill" style={{ width: `${Math.max(0, Math.min(100, value))}%` }} /></div>
    </div>
  );
}

function Crosshair({ spread, aiming, melee }: { spread: number; aiming: boolean; melee: boolean }) {
  if (melee) return <div class="crosshair dot" />;
  const g = Math.round(spread);
  return (
    <div class={`crosshair ${aiming ? 'aim' : ''}`}>
      <i style={{ transform: `translate(-50%, ${-g - 8}px)` }} />
      <i style={{ transform: `translate(-50%, ${g}px)` }} />
      <i class="h" style={{ transform: `translate(${-g - 8}px, -50%)` }} />
      <i class="h" style={{ transform: `translate(${g}px, -50%)` }} />
    </div>
  );
}

function HitMarker() {
  const m = hitMarker.value;
  const [shown, setShown] = useState<number | null>(null);
  useEffect(() => {
    if (!m) return;
    setShown(m.id);
    const t = setTimeout(() => setShown(null), 160);
    return () => clearTimeout(t);
  }, [m?.id]);
  if (!m || shown !== m.id) return null;
  return <div class={`hitmarker ${m.head ? 'head' : ''} ${m.kill ? 'kill' : ''}`}>✕</div>;
}

function Subtitles() {
  const lines = subtitles.value;
  if (!lines.length) return null;
  return (
    <div class="subtitles">
      {lines.map((l) => (
        <div key={l.id} class="line">
          <span class="speaker">{l.speaker}:</span> {l.text}
        </div>
      ))}
    </div>
  );
}

function Toast() {
  const t = toast.value;
  if (!t) return null;
  return <div class="toast" key={t.id}>{t.text}</div>;
}

function Debug() {
  const d = debug.value;
  return (
    <div class="debug">
      <div>{d.fps} fps · {d.ms.toFixed(1)} ms</div>
      <div>{d.drawCalls} draw calls · {Math.round(d.triangles / 1000)}k triangles</div>
      <div>{d.backend}</div>
      <div>{d.pos}</div>
    </div>
  );
}
