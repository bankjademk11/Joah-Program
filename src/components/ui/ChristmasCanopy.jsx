import React, { useEffect, useRef, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Volume2, VolumeX, Sparkles } from 'lucide-react';
import { isChristmasSeason } from './RainParticles';

/**
 * ChristmasCanopy — Grand Christmas Cozy Lights, Aurora, Shooting Stars, Interactive Sparkle Burst & Web Audio FX
 */
const FAIRY_BULBS_TOP = [
    { x: 3, y: 8, color: '#fde68a', glow: 'rgba(253,230,138,0.85)', delay: '0s', size: 7 },
    { x: 9, y: 15, color: '#fb7185', glow: 'rgba(251,113,133,0.85)', delay: '0.35s', size: 8 },
    { x: 15, y: 18, color: '#34d399', glow: 'rgba(52,211,153,0.8)', delay: '0.7s', size: 7 },
    { x: 21, y: 14, color: '#fbbf24', glow: 'rgba(251,191,36,0.9)', delay: '1.05s', size: 8 },
    { x: 27, y: 9, color: '#ffffff', glow: 'rgba(224,242,254,0.85)', delay: '0.2s', size: 6.5 },
    { x: 33, y: 16, color: '#fb7185', glow: 'rgba(251,113,133,0.85)', delay: '0.85s', size: 8 },
    { x: 39, y: 19, color: '#fde68a', glow: 'rgba(253,230,138,0.9)', delay: '1.3s', size: 7.5 },
    { x: 45, y: 14, color: '#34d399', glow: 'rgba(52,211,153,0.8)', delay: '0.5s', size: 7 },
    { x: 50, y: 10, color: '#fbbf24', glow: 'rgba(251,191,36,0.95)', delay: '0.1s', size: 8.5 },
    { x: 55, y: 14, color: '#fb7185', glow: 'rgba(251,113,133,0.85)', delay: '1.15s', size: 7.5 },
    { x: 61, y: 19, color: '#fde68a', glow: 'rgba(253,230,138,0.9)', delay: '0.6s', size: 8 },
    { x: 67, y: 16, color: '#34d399', glow: 'rgba(52,211,153,0.8)', delay: '1.4s', size: 7 },
    { x: 73, y: 9, color: '#ffffff', glow: 'rgba(224,242,254,0.85)', delay: '0.25s', size: 6.5 },
    { x: 79, y: 14, color: '#fbbf24', glow: 'rgba(251,191,36,0.9)', delay: '0.95s', size: 8 },
    { x: 85, y: 18, color: '#fb7185', glow: 'rgba(251,113,133,0.85)', delay: '0.45s', size: 7.5 },
    { x: 91, y: 15, color: '#34d399', glow: 'rgba(52,211,153,0.8)', delay: '1.2s', size: 7.5 },
    { x: 97, y: 8, color: '#fde68a', glow: 'rgba(253,230,138,0.85)', delay: '0.75s', size: 7 },
];

const BOKEH_ORBS = [
    { left: '6%', top: '34%', size: 90, color: 'rgba(251,191,36,0.16)', delay: '0s', dur: '7s' },
    { left: '14%', top: '62%', size: 70, color: 'rgba(244,63,94,0.14)', delay: '1.5s', dur: '8.5s' },
    { left: '88%', top: '38%', size: 110, color: 'rgba(251,191,36,0.18)', delay: '0.8s', dur: '6.8s' },
    { left: '92%', top: '64%', size: 80, color: 'rgba(52,211,153,0.14)', delay: '2.2s', dur: '9s' },
    { left: '80%', top: '24%', size: 75, color: 'rgba(254,240,138,0.16)', delay: '1.1s', dur: '7.5s' },
    { left: '19%', top: '22%', size: 65, color: 'rgba(56,189,248,0.14)', delay: '2.6s', dur: '8s' },
];

// Cozy celesta music-box melody notes (Jingle Bells + dreamy holiday harmony in Hz)
const MUSIC_BOX_NOTES = [
    // Phrase 1: E5 E5 E5 - E5 E5 E5
    { f: 659.25, d: 0.36 }, { f: 659.25, d: 0.36 }, { f: 659.25, d: 0.72 },
    { f: 659.25, d: 0.36 }, { f: 659.25, d: 0.36 }, { f: 659.25, d: 0.72 },
    // E5 G5 C5 D5 E5
    { f: 659.25, d: 0.36 }, { f: 783.99, d: 0.36 }, { f: 523.25, d: 0.50 }, { f: 587.33, d: 0.24 }, { f: 659.25, d: 1.15 },
    // F5 F5 F5 F5 - F5 E5 E5
    { f: 698.46, d: 0.36 }, { f: 698.46, d: 0.36 }, { f: 698.46, d: 0.50 }, { f: 698.46, d: 0.24 },
    { f: 698.46, d: 0.36 }, { f: 659.25, d: 0.36 }, { f: 659.25, d: 0.50 }, { f: 659.25, d: 0.24 },
    // E5 D5 D5 E5 D5 - G5
    { f: 659.25, d: 0.36 }, { f: 587.33, d: 0.36 }, { f: 587.33, d: 0.36 }, { f: 659.25, d: 0.36 },
    { f: 587.33, d: 0.72 }, { f: 783.99, d: 1.05 },
];

const ChristmasCanopy = () => {
    const isXmas = isChristmasSeason();
    const [soundEnabled, setSoundEnabled] = useState(false);
    const [bursts, setBursts] = useState([]);
    const audioCtxRef = useRef(null);
    const melodyTimerRef = useRef(null);
    const noteIndexRef = useRef(0);
    const soundEnabledRef = useRef(false);

    useEffect(() => {
        soundEnabledRef.current = soundEnabled;
    }, [soundEnabled]);

    const getAudioCtx = useCallback(() => {
        if (typeof window === 'undefined') return null;
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        if (!audioCtxRef.current) {
            audioCtxRef.current = new AudioCtx();
        }
        if (audioCtxRef.current.state === 'suspended') {
            audioCtxRef.current.resume().catch(() => {});
        }
        return audioCtxRef.current;
    }, []);

    // Soft celesta / music-box bell note
    const playBellNote = useCallback((freq, volume = 0.045, duration = 1.3) => {
        const ctx = getAudioCtx();
        if (!ctx) return;
        const now = ctx.currentTime;

        const osc = ctx.createOscillator();
        const overtone = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now);

        overtone.type = 'triangle';
        overtone.frequency.setValueAtTime(freq * 2, now);

        const overtoneGain = ctx.createGain();
        overtoneGain.gain.setValueAtTime(0.18, now);

        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(volume, now + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

        osc.connect(gain);
        overtone.connect(overtoneGain);
        overtoneGain.connect(gain);
        gain.connect(ctx.destination);

        osc.start(now);
        overtone.start(now);
        osc.stop(now + duration + 0.05);
        overtone.stop(now + duration + 0.05);
    }, [getAudioCtx]);

    // Magical sleigh-bell & sparkle chime burst on click
    const playSparkleChime = useCallback(() => {
        if (!soundEnabledRef.current) return;
        const notes = [1046.5, 1318.5, 1567.98, 2093.0]; // C6 E6 G6 C7
        notes.forEach((f, idx) => {
            setTimeout(() => {
                if (soundEnabledRef.current) {
                    playBellNote(f, 0.032, 0.75);
                }
            }, idx * 45);
        });
    }, [playBellNote]);

    // Gentle looping Christmas music-box scheduler
    useEffect(() => {
        if (!isXmas || !soundEnabled) {
            if (melodyTimerRef.current) {
                clearTimeout(melodyTimerRef.current);
                melodyTimerRef.current = null;
            }
            return;
        }

        let cancelled = false;
        const stepMelody = () => {
            if (cancelled || !soundEnabledRef.current) return;
            const note = MUSIC_BOX_NOTES[noteIndexRef.current % MUSIC_BOX_NOTES.length];
            noteIndexRef.current += 1;
            playBellNote(note.f, 0.04, 1.45);
            // Soft harmonic bass shimmer on bar starts
            if (noteIndexRef.current % 6 === 1) {
                playBellNote(note.f / 2, 0.022, 1.8);
            }
            melodyTimerRef.current = setTimeout(stepMelody, note.d * 1000);
        };

        stepMelody();
        return () => {
            cancelled = true;
            if (melodyTimerRef.current) {
                clearTimeout(melodyTimerRef.current);
                melodyTimerRef.current = null;
            }
        };
    }, [isXmas, soundEnabled, playBellNote]);

    // Cleanup AudioContext on unmount
    useEffect(() => {
        return () => {
            if (melodyTimerRef.current) clearTimeout(melodyTimerRef.current);
            if (audioCtxRef.current) {
                audioCtxRef.current.close().catch(() => {});
                audioCtxRef.current = null;
            }
        };
    }, []);

    // Interactive golden Christmas sparkle burst anywhere on click
    useEffect(() => {
        if (!isXmas) return;
        const handleGlobalClick = (e) => {
            // Skip bursts when clicking interactive form controls
            if (e.target?.closest?.('input, select, textarea')) return;
            const id = Date.now() + Math.random();
            setBursts((prev) => [...prev.slice(-5), { id, x: e.clientX, y: e.clientY }]);
            playSparkleChime();
            setTimeout(() => {
                setBursts((prev) => prev.filter((b) => b.id !== id));
            }, 950);
        };
        window.addEventListener('pointerdown', handleGlobalClick, { passive: true });
        return () => window.removeEventListener('pointerdown', handleGlobalClick);
    }, [isXmas, playSparkleChime]);

    const toggleSound = () => {
        const next = !soundEnabled;
        setSoundEnabled(next);
        if (next) {
            getAudioCtx();
            // Instant festive welcome chime
            [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
                setTimeout(() => playBellNote(f, 0.042, 0.9), idx * 65);
            });
        }
    };

    if (!isXmas) return null;

    return (
        <>
            <div
                className="fixed inset-0 pointer-events-none select-none overflow-hidden"
                style={{ zIndex: 1 }}
                aria-hidden="true"
            >
                <style>{`
                    @keyframes xmasAuroraWave {
                        0%, 100% { transform: translate3d(-4%, 0, 0) scaleY(1); opacity: 0.42; }
                        50% { transform: translate3d(4%, -10px, 0) scaleY(1.12); opacity: 0.68; }
                    }
                    @keyframes xmasBulbGlow {
                        0%, 100% { opacity: 0.98; transform: translate(-50%, -50%) scale(1.08); }
                        50% { opacity: 0.4; transform: translate(-50%, -50%) scale(0.78); }
                    }
                    @keyframes xmasBokehFloat {
                        0%, 100% { transform: translate3d(0, 0, 0) scale(0.92); opacity: 0.45; }
                        50% { transform: translate3d(12px, -18px, 0) scale(1.12); opacity: 0.85; }
                    }
                    @keyframes xmasShootingStar {
                        0% { transform: translate3d(-120px, -40px, 0) rotate(22deg); opacity: 0; }
                        4% { opacity: 0.95; }
                        14% { transform: translate3d(480px, 160px, 0) rotate(22deg); opacity: 0; }
                        100% { transform: translate3d(480px, 160px, 0) rotate(22deg); opacity: 0; }
                    }
                    @keyframes xmasMoonBreath {
                        0%, 100% { opacity: 0.35; transform: scale(0.95); }
                        50% { opacity: 0.65; transform: scale(1.08); }
                    }
                    @keyframes xmasBurstRing {
                        0% { transform: translate(-50%, -50%) scale(0.25); opacity: 0.95; }
                        100% { transform: translate(-50%, -50%) scale(1.65); opacity: 0; }
                    }
                    @keyframes xmasBurstStar {
                        0% { transform: translate(-50%, -50%) rotate(var(--ang)) translateY(0px) scale(1); opacity: 1; }
                        100% { transform: translate(-50%, -50%) rotate(var(--ang)) translateY(-48px) scale(0.2); opacity: 0; }
                    }
                    .xmas-aurora { animation: xmasAuroraWave 11s ease-in-out infinite; }
                    .xmas-bulb-fx { animation: xmasBulbGlow 2.4s ease-in-out infinite; }
                    .xmas-bokeh { animation: xmasBokehFloat var(--dur) ease-in-out infinite; }
                    .xmas-meteor-1 { animation: xmasShootingStar 9.5s ease-out 1.2s infinite; }
                    .xmas-meteor-2 { animation: xmasShootingStar 13s ease-out 5.8s infinite; }
                    .xmas-moon-aura { animation: xmasMoonBreath 5.5s ease-in-out infinite; }
                `}</style>

                {/* ── 1. Shimmering Northern Aurora Glow Across Upper Sky ──── */}
                <div
                    className="xmas-aurora absolute -top-12 -left-16 -right-16 h-[38vh]"
                    style={{
                        background:
                            'radial-gradient(ellipse 46% 55% at 72% 28%, rgba(52, 211, 153, 0.22) 0%, rgba(56, 189, 248, 0.12) 45%, transparent 78%), radial-gradient(ellipse 38% 48% at 28% 22%, rgba(251, 191, 36, 0.12) 0%, rgba(168, 85, 247, 0.08) 45%, transparent 76%)',
                        filter: 'blur(26px)',
                    }}
                />

                {/* ── 2. Warm Moonlight & Christmas Tree Star Halo Glow ────── */}
                <div
                    className="xmas-moon-aura absolute rounded-full"
                    style={{
                        left: '61%',
                        top: '7%',
                        width: '190px',
                        height: '190px',
                        background: 'radial-gradient(circle, rgba(254,249,195,0.28) 0%, rgba(253,230,138,0.08) 45%, transparent 72%)',
                        filter: 'blur(12px)',
                    }}
                />
                <div
                    className="xmas-moon-aura absolute rounded-full"
                    style={{
                        left: '78%',
                        top: '13%',
                        width: '140px',
                        height: '140px',
                        animationDelay: '1.8s',
                        background: 'radial-gradient(circle, rgba(251,191,36,0.34) 0%, rgba(245,158,11,0.10) 48%, transparent 72%)',
                        filter: 'blur(10px)',
                    }}
                />

                {/* ── 3. Shooting Stars Across the Night Sky ───────────────── */}
                <div
                    className="xmas-meteor-1 absolute"
                    style={{
                        left: '18%',
                        top: '12%',
                        width: '110px',
                        height: '2px',
                        background: 'linear-gradient(90deg, transparent 0%, rgba(253,230,138,0.5) 55%, #ffffff 100%)',
                        boxShadow: '0 0 8px 1px rgba(254,240,138,0.85)',
                        borderRadius: '999px',
                    }}
                />
                <div
                    className="xmas-meteor-2 absolute"
                    style={{
                        left: '52%',
                        top: '9%',
                        width: '90px',
                        height: '2px',
                        background: 'linear-gradient(90deg, transparent 0%, rgba(165,243,252,0.55) 55%, #ffffff 100%)',
                        boxShadow: '0 0 8px 1px rgba(165,243,252,0.85)',
                        borderRadius: '999px',
                    }}
                />

                {/* ── 4. Floating Warm Christmas Bokeh Orbs (Left & Right) ─── */}
                {BOKEH_ORBS.map((orb, idx) => (
                    <div
                        key={idx}
                        className="xmas-bokeh absolute rounded-full"
                        style={{
                            left: orb.left,
                            top: orb.top,
                            width: `${orb.size}px`,
                            height: `${orb.size}px`,
                            background: `radial-gradient(circle, ${orb.color} 0%, transparent 72%)`,
                            filter: 'blur(10px)',
                            animationDelay: orb.delay,
                            '--dur': orb.dur,
                        }}
                    />
                ))}

                {/* ── 5. Grand Glowing Fairy Lights Draped Under Navbar ────── */}
                <div className="absolute left-0 right-0 top-14 sm:top-20 lg:top-28">
                    <svg
                        viewBox="0 0 100 24"
                        preserveAspectRatio="none"
                        className="w-full h-7 sm:h-8 lg:h-9 overflow-visible"
                    >
                        <path
                            d="M 0 4 Q 13 22 27 9 Q 39 22 50 10 Q 61 22 73 9 Q 87 22 100 4"
                            fill="none"
                            stroke="rgba(15, 23, 42, 0.68)"
                            strokeWidth="0.32"
                        />
                    </svg>
                    {FAIRY_BULBS_TOP.map((b, idx) => (
                        <div
                            key={idx}
                            className="xmas-bulb-fx absolute rounded-full"
                            style={{
                                left: `${b.x}%`,
                                top: `${b.y}px`,
                                width: `${b.size}px`,
                                height: `${b.size}px`,
                                backgroundColor: b.color,
                                boxShadow: `0 0 10px 3px ${b.glow}, 0 0 22px 6px ${b.glow}`,
                                animationDelay: b.delay,
                            }}
                        />
                    ))}
                </div>

                {/* ── 6. Interactive Click Sparkle Bursts ──────────────────── */}
                {bursts.map((b) => (
                    <div key={b.id} className="fixed inset-0 pointer-events-none">
                        <div
                            style={{
                                position: 'fixed',
                                left: b.x,
                                top: b.y,
                                width: '44px',
                                height: '44px',
                                borderRadius: '999px',
                                border: '2px solid rgba(253, 230, 138, 0.85)',
                                boxShadow: '0 0 14px rgba(251, 191, 36, 0.75)',
                                animation: 'xmasBurstRing 0.7s ease-out forwards',
                            }}
                        />
                        {[0, 45, 90, 135, 180, 225, 270, 315].map((ang, i) => (
                            <div
                                key={i}
                                style={{
                                    position: 'fixed',
                                    left: b.x,
                                    top: b.y,
                                    width: '6px',
                                    height: '6px',
                                    borderRadius: '999px',
                                    backgroundColor: i % 3 === 0 ? '#fde68a' : i % 3 === 1 ? '#fb7185' : '#34d399',
                                    boxShadow: '0 0 8px rgba(254, 240, 138, 0.9)',
                                    '--ang': `${ang}deg`,
                                    animation: 'xmasBurstStar 0.8s cubic-bezier(0.16, 1, 0.3, 1) forwards',
                                }}
                            />
                        ))}
                    </div>
                ))}
            </div>

            {/* ── 7. Floating Christmas Music-Box & Chime Sound FX Toggle (Portal to body for reliable clicks) ── */}
            {typeof document !== 'undefined' && createPortal(
                <button
                    type="button"
                    onClick={toggleSound}
                    title={soundEnabled ? 'ปิดเพลง & เสียง FX คริสต์มาส' : 'เปิดเพลงกล่องดนตรี & เสียง FX คริสต์มาส'}
                    className={`fixed bottom-5 right-5 z-[60] pointer-events-auto flex items-center gap-2 px-3.5 py-2 rounded-full text-xs font-black border backdrop-blur-md shadow-xl transition-all duration-300 cursor-pointer hover:scale-105 active:scale-95 ${
                        soundEnabled
                            ? 'bg-gradient-to-r from-rose-600/90 via-red-500/90 to-amber-500/90 text-white border-amber-300/60 shadow-amber-500/30'
                            : 'bg-slate-900/80 text-amber-200 border-amber-400/35 hover:bg-slate-900/95 shadow-black/30'
                    }`}
                >
                    {soundEnabled ? (
                        <>
                            <Volume2 size={15} className="animate-pulse shrink-0" />
                            <span>🔔 Xmas Music ON</span>
                            <Sparkles size={13} className="text-amber-200 animate-spin" style={{ animationDuration: '4s' }} />
                        </>
                    ) : (
                        <>
                            <VolumeX size={15} className="shrink-0 opacity-80" />
                            <span>🎵 ເປີດເພງ &amp; FX ຄຣິສມາສ</span>
                        </>
                    )}
                </button>,
                document.body
            )}
        </>
    );
};

export default ChristmasCanopy;
