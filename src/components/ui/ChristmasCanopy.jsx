import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Gift, Sparkles, X } from 'lucide-react';
import { isChristmasSeason } from './RainParticles';

/**
 * ChristmasCanopy — Minimal & Elegant Christmas Cozy Overlay
 * 1. Subtle silky diagonal aurora shimmer (strictly upper sky, never washes out moon or text)
 * 2. Delicate warm-gold fairy lights draped cleanly beneath the Navbar
 * 3. Occasional subtle shooting star & soft click sparkle ring
 * 4. Frosted Snow Rim CSS for home cards & clock (.xmas-festive-home)
 * 5. Cute Gift Box Easter Egg at bottom-right with random staff holiday wishes
 */
const FAIRY_BULBS = [
    { x: 6, y: 9, color: '#fef3c7', glow: 'rgba(253,230,138,0.65)', delay: '0s' },
    { x: 14, y: 14, color: '#fbbf24', glow: 'rgba(251,191,36,0.65)', delay: '0.6s' },
    { x: 22, y: 11, color: '#fda4af', glow: 'rgba(251,113,133,0.55)', delay: '1.2s' },
    { x: 30, y: 8, color: '#fef3c7', glow: 'rgba(253,230,138,0.65)', delay: '0.3s' },
    { x: 39, y: 14, color: '#fbbf24', glow: 'rgba(251,191,36,0.65)', delay: '1.0s' },
    { x: 50, y: 10, color: '#fef3c7', glow: 'rgba(253,230,138,0.7)', delay: '0.5s' },
    { x: 61, y: 14, color: '#fbbf24', glow: 'rgba(251,191,36,0.65)', delay: '1.4s' },
    { x: 70, y: 8, color: '#fef3c7', glow: 'rgba(253,230,138,0.65)', delay: '0.2s' },
    { x: 78, y: 11, color: '#fda4af', glow: 'rgba(251,113,133,0.55)', delay: '0.9s' },
    { x: 86, y: 14, color: '#fbbf24', glow: 'rgba(251,191,36,0.65)', delay: '1.5s' },
    { x: 94, y: 9, color: '#fef3c7', glow: 'rgba(253,230,138,0.65)', delay: '0.4s' },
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

const ChristmasCanopy = () => {
    const isXmas = isChristmasSeason();
    const [bursts, setBursts] = useState([]);
    const [wishOpen, setWishOpen] = useState(false);
    const [wishIndex, setWishIndex] = useState(0);

    // Subtle golden sparkle ring on click
    useEffect(() => {
        if (!isXmas) return;
        const handleGlobalClick = (e) => {
            if (e.target?.closest?.('input, select, textarea')) return;
            const id = Date.now() + Math.random();
            setBursts((prev) => [...prev.slice(-3), { id, x: e.clientX, y: e.clientY }]);
            setTimeout(() => {
                setBursts((prev) => prev.filter((b) => b.id !== id));
            }, 800);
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
            <div
                className="fixed inset-0 pointer-events-none select-none overflow-hidden"
                style={{ zIndex: 1 }}
                aria-hidden="true"
            >
                <style>{`
                    @keyframes xmasAuroraSilk {
                        0%, 100% {
                            transform: translate3d(-2%, 0px, 0) scaleY(0.96);
                            opacity: 0.24;
                        }
                        50% {
                            transform: translate3d(2.5%, -6px, 0) scaleY(1.06);
                            opacity: 0.42;
                        }
                    }
                    @keyframes xmasBulbSoft {
                        0%, 100% { opacity: 0.92; transform: translate(-50%, -50%) scale(1); }
                        50% { opacity: 0.45; transform: translate(-50%, -50%) scale(0.84); }
                    }
                    @keyframes xmasShootingStar {
                        0% { transform: translate3d(-100px, -35px, 0) rotate(20deg); opacity: 0; }
                        3% { opacity: 0.85; }
                        11% { transform: translate3d(380px, 125px, 0) rotate(20deg); opacity: 0; }
                        100% { transform: translate3d(380px, 125px, 0) rotate(20deg); opacity: 0; }
                    }
                    @keyframes xmasBurstRing {
                        0% { transform: translate(-50%, -50%) scale(0.25); opacity: 0.75; }
                        100% { transform: translate(-50%, -50%) scale(1.4); opacity: 0; }
                    }
                    @keyframes xmasBurstDot {
                        0% { transform: translate(-50%, -50%) rotate(var(--ang)) translateY(0px) scale(1); opacity: 0.9; }
                        100% { transform: translate(-50%, -50%) rotate(var(--ang)) translateY(-34px) scale(0.15); opacity: 0; }
                    }
                    @keyframes xmasGiftWiggle {
                        0%, 84%, 100% { transform: rotate(0deg) scale(1); }
                        88% { transform: rotate(-9deg) scale(1.08); }
                        92% { transform: rotate(9deg) scale(1.08); }
                        96% { transform: rotate(-5deg) scale(1.04); }
                    }
                    .xmas-aurora-silk { animation: xmasAuroraSilk 16s ease-in-out infinite; will-change: transform, opacity; }
                    .xmas-bulb-soft { animation: xmasBulbSoft 3s ease-in-out infinite; }
                    .xmas-meteor { animation: xmasShootingStar 14s ease-out 2.5s infinite; }
                    .xmas-gift-btn { animation: xmasGiftWiggle 4.5s ease-in-out infinite; }

                    /* ❄️ Fluffy Snow Blanket & Icicle Cap Covering Top of Every Home Card & Clock */
                    .xmas-festive-home .glass-card,
                    .xmas-festive-home .xmas-snow-card {
                        position: relative !important;
                        border: 1.5px solid rgba(224, 242, 254, 0.45) !important;
                        box-shadow:
                            0 18px 38px -12px rgba(2, 6, 23, 0.62),
                            0 0 22px -6px rgba(186, 230, 253, 0.28) !important;
                    }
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
                        background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 360 32' preserveAspectRatio='none'%3E%3Cdefs%3E%3ClinearGradient id='sn' x1='0' y1='0' x2='0' y2='1'%3E%3Cstop offset='0%25' stop-color='%23ffffff'/%3E%3Cstop offset='65%25' stop-color='%23f0f9ff'/%3E%3Cstop offset='100%25' stop-color='%23bae6fd'/%3E%3C/linearGradient%3E%3C/defs%3E%3Cpath d='M0 0 H360 V13 C346 13 340 23 328 21 C318 19 314 11 302 12 C288 13 284 26 270 25 C258 24 252 13 238 14 C226 15 222 22 210 20 C198 18 194 11 180 12 C164 13 158 27 142 25 C128 23 124 12 110 13 C96 14 90 24 76 22 C64 20 58 12 46 13 C32 14 26 25 14 22 C6 20 2 15 0 13 Z' fill='url(%23sn)'/%3E%3Cpath d='M18 11 C36 9 54 12 72 10 M118 9 C142 12 162 8 186 10 M236 10 C260 8 286 12 314 9' stroke='%23ffffff' stroke-width='2.2' stroke-linecap='round' fill='none' opacity='0.9'/%3E%3C/svg%3E");
                        filter: drop-shadow(0 3px 4px rgba(15, 23, 42, 0.35));
                    }
                    .xmas-festive-home .glass-card::after {
                        content: '';
                        position: absolute;
                        top: 0;
                        left: 0;
                        right: 0;
                        height: 44px;
                        z-index: 24;
                        pointer-events: none;
                        background: linear-gradient(to bottom, rgba(224, 242, 254, 0.22) 0%, transparent 100%);
                    }
                `}</style>

                {/* ── 1. Subtle, Thin Silky Aurora Shimmer (Strictly Upper Edge) ── */}
                <div
                    className="hidden sm:block absolute top-0 left-0 right-0 h-[28vh] overflow-hidden"
                    style={{
                        mixBlendMode: 'screen',
                        WebkitMaskImage: 'linear-gradient(to bottom, rgba(0,0,0,0.85) 0%, rgba(0,0,0,0.5) 55%, transparent 100%)',
                        maskImage: 'linear-gradient(to bottom, rgba(0,0,0,0.85) 0%, rgba(0,0,0,0.5) 55%, transparent 100%)',
                    }}
                >
                    <svg
                        viewBox="0 0 1440 240"
                        preserveAspectRatio="none"
                        className="xmas-aurora-silk absolute -top-4 -left-[6%] w-[112%] h-full"
                        style={{ filter: 'blur(18px)' }}
                    >
                        <defs>
                            <linearGradient id="auroraMinimal" x1="0%" y1="100%" x2="0%" y2="0%">
                                <stop offset="0%" stopColor="#34d399" stopOpacity="0" />
                                <stop offset="30%" stopColor="#34d399" stopOpacity="0.65" />
                                <stop offset="68%" stopColor="#38bdf8" stopOpacity="0.45" />
                                <stop offset="100%" stopColor="#a78bfa" stopOpacity="0" />
                            </linearGradient>
                        </defs>
                        <path
                            d="M 420 155 C 640 120, 820 150, 1020 105 C 1180 70, 1340 95, 1480 65 L 1480 0 C 1300 10, 1140 18, 960 40 C 780 62, 600 55, 420 95 Z"
                            fill="url(#auroraMinimal)"
                        />
                    </svg>
                </div>

                {/* ── 2. Single Gentle Shooting Star ───────────────────────── */}
                <div
                    className="xmas-meteor hidden sm:block absolute"
                    style={{
                        left: '16%',
                        top: '13%',
                        width: '85px',
                        height: '1.5px',
                        background: 'linear-gradient(90deg, transparent 0%, rgba(254,240,138,0.45) 60%, #ffffff 100%)',
                        boxShadow: '0 0 6px 1px rgba(254,240,138,0.65)',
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
                                backgroundColor: b.color,
                                boxShadow: `0 0 6px 2px ${b.glow}, 0 0 12px 3px ${b.glow}`,
                                animationDelay: b.delay,
                            }}
                        />
                    ))}
                </div>

                {/* ── 4. Soft Click Sparkle Ring ───────────────────────────── */}
                {bursts.map((b) => (
                    <div key={b.id} className="fixed inset-0 pointer-events-none">
                        <div
                            style={{
                                position: 'fixed',
                                left: b.x,
                                top: b.y,
                                width: '34px',
                                height: '34px',
                                borderRadius: '999px',
                                border: '1.5px solid rgba(253, 230, 138, 0.7)',
                                boxShadow: '0 0 10px rgba(251, 191, 36, 0.5)',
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
                                    width: '4.5px',
                                    height: '4.5px',
                                    borderRadius: '999px',
                                    backgroundColor: i % 2 === 0 ? '#fef08a' : '#fda4af',
                                    boxShadow: '0 0 6px rgba(254, 240, 138, 0.8)',
                                    '--ang': `${ang}deg`,
                                    animation: 'xmasBurstDot 0.7s cubic-bezier(0.16, 1, 0.3, 1) forwards',
                                }}
                            />
                        ))}
                    </div>
                ))}
            </div>

            {/* ── 5. Cute Gift Box Easter Egg (Portal to body, bottom-right) ── */}
            {typeof document !== 'undefined' && createPortal(
                <div className="fixed bottom-5 right-5 z-[60] flex flex-col items-end gap-2.5 pointer-events-none">
                    {wishOpen && (
                        <div
                            onClick={(e) => e.stopPropagation()}
                            className="pointer-events-auto w-72 sm:w-80 rounded-2xl bg-slate-900/90 backdrop-blur-xl border border-amber-300/40 border-t-2 border-t-white/60 shadow-2xl shadow-black/50 p-4 text-left animate-fade-in-up"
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
                        className="xmas-gift-btn pointer-events-auto group flex items-center gap-2 px-3.5 py-2.5 rounded-full bg-gradient-to-r from-rose-600/95 via-red-500/95 to-amber-500/95 text-white border border-amber-200/60 shadow-xl shadow-rose-900/40 hover:scale-110 active:scale-95 transition-all cursor-pointer"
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
