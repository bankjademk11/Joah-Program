import React, { useEffect, useState, memo } from 'react';
import { createPortal } from 'react-dom';
import { Gift, Sparkles, X } from 'lucide-react';
import { isChristmasSeason } from './RainParticles';

/**
 * ChristmasCanopy — Lightweight, Flicker-Free Christmas Cozy Overlay
 * Optimized for office PCs / integrated Intel UHD GPUs:
 * - Zero mix-blend-mode + filter:blur() + mask-image stacking (prevents Chromium Windows flicker)
 * - Zero backdrop-filter:blur(40px) thrashing on Home cards over live canvas
 * - Zero CSS filter:drop-shadow() on card snow caps (shadow baked into SVG)
 * - Static backdrop memoized so click sparkles / gift popup never trigger style recalc
 */
const FAIRY_BULBS = [
    { x: 6, y: 9, color: '#fef3c7', glow: 'rgba(253,230,138,0.55)', delay: '0s' },
    { x: 14, y: 14, color: '#fbbf24', glow: 'rgba(251,191,36,0.55)', delay: '0.6s' },
    { x: 22, y: 11, color: '#fda4af', glow: 'rgba(251,113,133,0.48)', delay: '1.2s' },
    { x: 30, y: 8, color: '#fef3c7', glow: 'rgba(253,230,138,0.55)', delay: '0.3s' },
    { x: 39, y: 14, color: '#fbbf24', glow: 'rgba(251,191,36,0.55)', delay: '1.0s' },
    { x: 50, y: 10, color: '#fef3c7', glow: 'rgba(253,230,138,0.6)', delay: '0.5s' },
    { x: 61, y: 14, color: '#fbbf24', glow: 'rgba(251,191,36,0.55)', delay: '1.4s' },
    { x: 70, y: 8, color: '#fef3c7', glow: 'rgba(253,230,138,0.55)', delay: '0.2s' },
    { x: 78, y: 11, color: '#fda4af', glow: 'rgba(251,113,133,0.48)', delay: '0.9s' },
    { x: 86, y: 14, color: '#fbbf24', glow: 'rgba(251,191,36,0.55)', delay: '1.5s' },
    { x: 94, y: 9, color: '#fef3c7', glow: 'rgba(253,230,138,0.55)', delay: '0.4s' },
];

const HOLIDAY_WISHES = [
    { icon: '🎄', title: 'Merry Christmas JOAH Team!', text: 'ຂໍໃຫ້ມື້ນີ້ເປັນມື້ທີ່ດີ ຂາຍດີໆ ສະຕັອກກົງເປະ ບໍ່ມີຂໍ້ຜິດພາດເລີຍ!' },
    { icon: '🎅', title: 'ກຳລັງໃຈຈາກຊານຕ້າ', text: 'ຂອບໃຈທີ່ຕັ້ງໃຈເຮັດວຽກໜັກຕະຫຼອດປີ ຂໍໃຫ້ມີຄວາມສຸກ ແລະ ສຸຂະພາບແຂງແຮງ!' },
    { icon: '✨', title: 'Warm December Wishes', text: 'ຂໍໃຫ້ທຸກອໍເດີລາບລື່ນ ລູກຄ້າຍິ້ມແຍ້ມ ແລະ ໄດ້ພັກຜ່ອນຢ່າງອົບອຸ່ນ!' },
    { icon: '🎁', title: 'Special Gift for You', text: 'ເຈົ້າເກັ່ງຫຼາຍແລ້ວ! ພັກດື່ມນ້ຳອຸ່ນໆ ແລ້ວສູ້ຕໍ່ໄປນຳກັນເດີ້!' },
    { icon: '⛄', title: 'Snowy Good Luck', text: 'ຂໍໃຫ້ໂຊກດີ ມີຮອຍຍິ້ມຕະຫຼອດມື້ ແລະ ພົບແຕ່ເລື່ອງດີໆ ໃນເດືອນທັນວາ!' },
    { icon: '🔔', title: 'Jingle All The Way', text: 'ທີມງານ JOAH ທຸກສາຂາສຸດຍອດທີ່ສຸດ ຂໍໃຫ້ຍອດຂາຍປັງໆ ຕະຫຼອດເທດສະການ!' },
    { icon: '⭐', title: 'Shine Bright', text: 'ທຸກຄວາມພະຍາຍາມຂອງເຈົ້າມີຄວາມໝາຍ ຂໍໃຫ້ປີນີ້ຈົບລົງຢ່າງສວຍງາມ!' },
    { icon: '🦌', title: 'Reindeer Express', text: 'ສົ່ງພະລັງບວກ ແລະ ຄວາມອົບອຸ່ນໃຫ້ທັງໜ້າຮ້ານ ແລະ ສາງຫຼັງຮ້ານທຸກຄົນ!' },
];

const CHRISTMAS_STYLES = `
    @keyframes xmasAuroraBreath {
        0%, 100% { opacity: 0.28; }
        50% { opacity: 0.52; }
    }
    @keyframes xmasBulbSoft {
        0%, 100% { opacity: 0.92; }
        50% { opacity: 0.45; }
    }
    @keyframes xmasShootingStar {
        0% { transform: translate3d(-100px, -35px, 0) rotate(20deg); opacity: 0; }
        3% { opacity: 0.8; }
        11% { transform: translate3d(360px, 120px, 0) rotate(20deg); opacity: 0; }
        100% { transform: translate3d(360px, 120px, 0) rotate(20deg); opacity: 0; }
    }
    @keyframes xmasBurstRing {
        0% { transform: translate(-50%, -50%) scale(0.25); opacity: 0.72; }
        100% { transform: translate(-50%, -50%) scale(1.35); opacity: 0; }
    }
    @keyframes xmasBurstDot {
        0% { transform: translate(-50%, -50%) rotate(var(--ang)) translateY(0px) scale(1); opacity: 0.85; }
        100% { transform: translate(-50%, -50%) rotate(var(--ang)) translateY(-30px) scale(0.2); opacity: 0; }
    }
    @keyframes xmasGiftWiggle {
        0%, 86%, 100% { transform: rotate(0deg); }
        90% { transform: rotate(-7deg); }
        94% { transform: rotate(7deg); }
        97% { transform: rotate(-4deg); }
    }
    .xmas-aurora-glow { animation: xmasAuroraBreath 14s ease-in-out infinite; }
    .xmas-bulb-soft { animation: xmasBulbSoft 3.2s ease-in-out infinite; }
    .xmas-meteor { animation: xmasShootingStar 15s ease-out 2.5s infinite; }
    .xmas-gift-btn { animation: xmasGiftWiggle 5s ease-in-out infinite; }

    @media (prefers-reduced-motion: reduce) {
        .xmas-aurora-glow, .xmas-bulb-soft, .xmas-meteor, .xmas-gift-btn {
            animation: none !important;
        }
    }

    /* ❄️ Flicker-free frosted cards over live seasonal canvas (no expensive backdrop-blur re-sampling per frame) */
    .xmas-festive-home .glass-card {
        position: relative !important;
        -webkit-backdrop-filter: none !important;
        backdrop-filter: none !important;
        background-color: rgba(255, 255, 255, 0.88) !important;
        border: 1.5px solid rgba(224, 242, 254, 0.55) !important;
        box-shadow: 0 14px 32px -12px rgba(2, 6, 23, 0.55) !important;
    }
    .dark .xmas-festive-home .glass-card {
        background-color: rgba(15, 23, 42, 0.82) !important;
        border: 1.5px solid rgba(186, 230, 253, 0.35) !important;
    }
    .xmas-festive-home .xmas-snow-card {
        position: relative !important;
    }
    /* Avoid double snow cap when .xmas-snow-card wraps a .glass-card (e.g. BigDigitalClock) */
    .xmas-festive-home .xmas-snow-card .glass-card::before,
    .xmas-festive-home .xmas-snow-card .glass-card::after {
        display: none !important;
    }

    /* ❄️ Fluffy Snow Cap SVG with baked shadow (zero CSS filter:drop-shadow GPU passes) */
    .xmas-festive-home .glass-card::before,
    .xmas-festive-home .xmas-snow-card::before {
        content: '';
        position: absolute;
        top: -1px;
        left: -1px;
        right: -1px;
        height: 26px;
        z-index: 25;
        pointer-events: none;
        background-repeat: no-repeat;
        background-size: 100% 100%;
        background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 360 34' preserveAspectRatio='none'%3E%3Cdefs%3E%3ClinearGradient id='sn' x1='0' y1='0' x2='0' y2='1'%3E%3Cstop offset='0%25' stop-color='%23ffffff'/%3E%3Cstop offset='65%25' stop-color='%23f0f9ff'/%3E%3Cstop offset='100%25' stop-color='%23bae6fd'/%3E%3C/linearGradient%3E%3C/defs%3E%3Cpath d='M0 2 H360 V15 C346 15 340 25 328 23 C318 21 314 13 302 14 C288 15 284 28 270 27 C258 26 252 15 238 16 C226 17 222 24 210 22 C198 20 194 13 180 14 C164 15 158 29 142 27 C128 25 124 14 110 15 C96 16 90 26 76 24 C64 22 58 14 46 15 C32 16 26 27 14 24 C6 22 2 17 0 15 Z' fill='rgba(15,23,42,0.22)'/%3E%3Cpath d='M0 0 H360 V13 C346 13 340 23 328 21 C318 19 314 11 302 12 C288 13 284 26 270 25 C258 24 252 13 238 14 C226 15 222 22 210 20 C198 18 194 11 180 12 C164 13 158 27 142 25 C128 23 124 12 110 13 C96 14 90 24 76 22 C64 20 58 12 46 13 C32 14 26 25 14 22 C6 20 2 15 0 13 Z' fill='url(%23sn)'/%3E%3Cpath d='M18 11 C36 9 54 12 72 10 M118 9 C142 12 162 8 186 10 M236 10 C260 8 286 12 314 9' stroke='%23ffffff' stroke-width='2.2' stroke-linecap='round' fill='none' opacity='0.9'/%3E%3C/svg%3E");
    }
    .xmas-festive-home .glass-card::after {
        content: '';
        position: absolute;
        top: 0;
        left: 0;
        right: 0;
        height: 36px;
        z-index: 24;
        pointer-events: none;
        background: linear-gradient(to bottom, rgba(224, 242, 254, 0.16) 0%, transparent 100%);
    }
`;

const ChristmasStaticBackdrop = memo(function ChristmasStaticBackdrop() {
    return (
        <div
            className="fixed inset-0 pointer-events-none select-none overflow-hidden"
            style={{ zIndex: 2, contain: 'layout style paint' }}
            aria-hidden="true"
        >
            <style>{CHRISTMAS_STYLES}</style>

            {/* ── 1. Soft Pre-Feathered Aurora Glow (Pure CSS gradient, zero blur/blend flicker) ── */}
            <div
                className="xmas-aurora-glow hidden sm:block absolute top-0 left-0 right-0 h-[24vh]"
                style={{
                    background:
                        'radial-gradient(65% 85% at 72% 0%, rgba(52, 211, 153, 0.24) 0%, rgba(56, 189, 248, 0.14) 42%, rgba(167, 139, 250, 0.06) 68%, transparent 100%)',
                }}
            />

            {/* ── 2. Single Gentle Shooting Star ───────────────────────── */}
            <div
                className="xmas-meteor hidden sm:block absolute"
                style={{
                    left: '16%',
                    top: '13%',
                    width: '80px',
                    height: '1.5px',
                    background: 'linear-gradient(90deg, transparent 0%, rgba(254,240,138,0.45) 60%, #ffffff 100%)',
                    borderRadius: '999px',
                }}
            />

            {/* ── 3. Delicate Warm-Gold Fairy Lights Tucked Under Navbar ── */}
            <div className="absolute left-0 right-0 top-14 sm:top-20 lg:top-28">
                <svg
                    viewBox="0 0 100 22"
                    preserveAspectRatio="none"
                    className="w-full h-6 sm:h-7 overflow-visible"
                >
                    <path
                        d="M 0 3 Q 15 17 30 8 Q 40 16 50 10 Q 60 16 70 8 Q 85 17 100 3"
                        fill="none"
                        stroke="rgba(15, 23, 42, 0.5)"
                        strokeWidth="0.26"
                    />
                </svg>
                {FAIRY_BULBS.map((b, idx) => (
                    <div
                        key={idx}
                        className="xmas-bulb-soft absolute rounded-full"
                        style={{
                            left: `${b.x}%`,
                            top: `${b.y}px`,
                            width: '5px',
                            height: '5px',
                            transform: 'translate(-50%, -50%)',
                            backgroundColor: b.color,
                            boxShadow: `0 0 7px 2px ${b.glow}`,
                            animationDelay: b.delay,
                        }}
                    />
                ))}
            </div>
        </div>
    );
});

const ChristmasCanopy = () => {
    const isXmas = isChristmasSeason();
    const [bursts, setBursts] = useState([]);
    const [wishOpen, setWishOpen] = useState(false);
    const [wishIndex, setWishIndex] = useState(0);

    // Subtle golden sparkle ring on click
    useEffect(() => {
        if (!isXmas) return;
        const handleGlobalClick = (e) => {
            if (e.target?.closest?.('input, select, textarea, button, a')) return;
            const id = Date.now() + Math.random();
            setBursts((prev) => [...prev.slice(-2), { id, x: e.clientX, y: e.clientY }]);
            setTimeout(() => {
                setBursts((prev) => prev.filter((b) => b.id !== id));
            }, 720);
        };
        window.addEventListener('pointerdown', handleGlobalClick, { passive: true });
        return () => window.removeEventListener('pointerdown', handleGlobalClick);
    }, [isXmas]);

    const handleOpenGift = (e) => {
        e.stopPropagation();
        let nextIdx = Math.floor(Math.random() * HOLIDAY_WISHES.length);
        if (wishOpen && nextIdx === wishIndex) {
            nextIdx = (nextIdx + 1) % HOLIDAY_WISHES.length;
        }
        setWishIndex(nextIdx);
        setWishOpen(true);
    };

    if (!isXmas) return null;

    const currentWish = HOLIDAY_WISHES[wishIndex];

    return (
        <>
            <ChristmasStaticBackdrop />

            {/* ── 4. Soft Click Sparkle Ring (isolated from static backdrop) ── */}
            {bursts.length > 0 && (
                <div className="fixed inset-0 pointer-events-none select-none overflow-hidden" style={{ zIndex: 2 }} aria-hidden="true">
                    {bursts.map((b) => (
                        <div key={b.id}>
                            <div
                                style={{
                                    position: 'fixed',
                                    left: b.x,
                                    top: b.y,
                                    width: '32px',
                                    height: '32px',
                                    borderRadius: '999px',
                                    border: '1.5px solid rgba(253, 230, 138, 0.7)',
                                    animation: 'xmasBurstRing 0.65s ease-out forwards',
                                }}
                            />
                            {[0, 60, 120, 180, 240, 300].map((ang, i) => (
                                <div
                                    key={i}
                                    style={{
                                        position: 'fixed',
                                        left: b.x,
                                        top: b.y,
                                        width: '4px',
                                        height: '4px',
                                        borderRadius: '999px',
                                        backgroundColor: i % 2 === 0 ? '#fef08a' : '#fda4af',
                                        '--ang': `${ang}deg`,
                                        animation: 'xmasBurstDot 0.65s cubic-bezier(0.16, 1, 0.3, 1) forwards',
                                    }}
                                />
                            ))}
                        </div>
                    ))}
                </div>
            )}

            {/* ── 5. Cute Gift Box Easter Egg (Portal to body, bottom-right) ── */}
            {typeof document !== 'undefined' && createPortal(
                <div className="fixed bottom-5 right-5 z-[60] flex flex-col items-end gap-2.5 pointer-events-none">
                    {wishOpen && (
                        <div
                            onClick={(e) => e.stopPropagation()}
                            className="pointer-events-auto w-72 sm:w-80 rounded-2xl bg-slate-900/95 border border-amber-300/40 border-t-2 border-t-white/60 shadow-2xl shadow-black/50 p-4 text-left animate-fade-in-up"
                        >
                            <div className="flex items-start justify-between gap-2 mb-2">
                                <div className="flex items-center gap-2">
                                    <span className="text-xl leading-none">{currentWish.icon}</span>
                                    <span className="text-xs font-black text-amber-300 tracking-wide">
                                        {currentWish.title}
                                    </span>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setWishOpen(false)}
                                    className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition cursor-pointer"
                                    aria-label="Close wish"
                                >
                                    <X size={14} />
                                </button>
                            </div>
                            <p className="text-xs text-slate-100 leading-relaxed font-medium mb-3">
                                {currentWish.text}
                            </p>
                            <div className="flex items-center justify-between pt-2 border-t border-white/10">
                                <span className="text-[10px] text-amber-200/70 font-bold">JOAH Christmas Wish</span>
                                <button
                                    type="button"
                                    onClick={handleOpenGift}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-gradient-to-r from-rose-500 to-amber-500 hover:from-rose-400 hover:to-amber-400 text-white text-[10px] font-black transition cursor-pointer active:scale-95"
                                >
                                    <Sparkles size={11} />
                                    <span>ສຸ່ມຄຳອວຍພອນໃໝ່</span>
                                </button>
                            </div>
                        </div>
                    )}

                    <button
                        type="button"
                        onClick={handleOpenGift}
                        title="ເປີດກ່ອງຂອງຂວັນຄຣິສມາສ 🎁"
                        className="xmas-gift-btn pointer-events-auto group flex items-center gap-2 px-3.5 py-2.5 rounded-full bg-gradient-to-r from-rose-600 via-red-500 to-amber-500 text-white border border-amber-200/60 shadow-lg shadow-rose-900/40 hover:scale-105 active:scale-95 transition-transform cursor-pointer"
                    >
                        <Gift size={16} className="shrink-0" />
                        <span className="text-[11px] font-black tracking-wide hidden sm:inline">
                            {wishOpen ? 'ເປີດອີກກ່ອງ' : 'ຂອງຂວັນ'}
                        </span>
                    </button>
                </div>,
                document.body
            )}
        </>
    );
};

export default ChristmasCanopy;
