import { useEffect, useRef, useState } from "react";
import styles from "./expedition.module.css";

function createWind() {
  const audio = new AudioContext();
  const buffer = audio.createBuffer(1, audio.sampleRate * 8, audio.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const air = audio.createBufferSource();
  air.buffer = buffer;
  air.loop = true;
  const filter = audio.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = 340;
  filter.Q.value = 3;
  const drift = audio.createOscillator();
  drift.frequency.value = 0.077;
  const range = audio.createGain();
  range.gain.value = 140;
  drift.connect(range).connect(filter.frequency);
  const gain = audio.createGain();
  gain.gain.value = 0;
  air.connect(filter).connect(gain).connect(audio.destination);
  drift.start();
  air.start();
  return { audio, gain: gain.gain };
}

export function Ambience() {
  const [enabled, setEnabled] = useState(false);
  const wind = useRef<ReturnType<typeof createWind> | null>(null);
  const [failed, setFailed] = useState(false);
  const timeout = useRef<number>(undefined);
  useEffect(
    () => () => {
      window.clearTimeout(timeout.current);
      void wind.current?.audio.close();
    },
    [],
  );
  async function toggle() {
    try {
      wind.current ??= createWind();
      const { audio, gain } = wind.current;
      window.clearTimeout(timeout.current);
      if (!enabled) await audio.resume();
      gain.setTargetAtTime(enabled ? 0 : 0.43, audio.currentTime, enabled ? 0.09 : 0.42);
      if (enabled) timeout.current = window.setTimeout(() => void audio.suspend(), 600);
      setEnabled(!enabled);
    } catch {
      setFailed(true);
    }
  }
  return (
    <button
      type="button"
      aria-label="环境音"
      aria-pressed={enabled}
      disabled={failed}
      className={styles.audio}
      onClick={toggle}
    >
      <span aria-hidden="true">
        {[6, 11, 21, 13, 8, 17, 10, 5].map((height, index) => (
          <i key={height} style={{ height, animationDelay: `${-index * 0.17}s` }} />
        ))}
      </span>
      {failed ? "音效不可用" : enabled ? "声音 开" : "声音 关"}
    </button>
  );
}
