/* eslint-disable react-refresh/only-export-components */
import { useEffect, useRef, useState } from "react";

/* =====================================================================
   FX - hiệu ứng giao diện dùng chung cho storefront FShop
   - useSiteFx()  : cuộn hiện dần, nghiêng 3D, gợn sóng nút, glow chuột ở hero
   - FxChrome     : thanh tiến trình cuộn + nút lên đầu trang
   - CountUp      : số đếm chạy khi cuộn tới
   - bayVaoGio()  : ảnh sản phẩm bay vào icon giỏ hàng
   - Ic           : bộ icon SVG dùng chung
   Tất cả đều tôn trọng prefers-reduced-motion.
   ===================================================================== */

const REVEAL_SELECTORS = [
    ".fx-sec-head",
    ".fx-svc",
    ".fx-cat",
    ".fx-card",
    ".fx-promo > *",
    ".fx-brand-card",
    ".fx-footer-col",
    ".fx-footer-company",
].join(",");

const RIPPLE_SELECTORS = ".fx-ripple, .detail-buttons button";

const giamChuyenDong = () =>
    typeof window !== "undefined" &&
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function useSiteFx() {
    useEffect(() => {
        if (typeof window === "undefined") return undefined;
        const reduce = giamChuyenDong();
        const cleanups = [];

        /* ---------- Gợn sóng khi bấm nút (chạy cả khi reduce vì rất nhẹ => bỏ nếu reduce) ---------- */
        if (!reduce) {
            const onDown = (e) => {
                const btn = e.target.closest?.(RIPPLE_SELECTORS);
                if (!btn || btn.disabled) return;
                const r = btn.getBoundingClientRect();
                const size = Math.max(r.width, r.height) * 2;
                const dot = document.createElement("span");
                dot.className = "fx-rip";
                dot.style.width = dot.style.height = `${size}px`;
                dot.style.left = `${e.clientX - r.left - size / 2}px`;
                dot.style.top = `${e.clientY - r.top - size / 2}px`;
                if (getComputedStyle(btn).position === "static") btn.style.position = "relative";
                btn.style.overflow = "hidden";
                btn.appendChild(dot);
                setTimeout(() => dot.remove(), 700);
            };
            document.addEventListener("pointerdown", onDown);
            cleanups.push(() => document.removeEventListener("pointerdown", onDown));
        }

        if (reduce) return () => cleanups.forEach((f) => f());

        /* ---------- Cuộn tới đâu hiện tới đó ---------- */
        let io = null;
        if ("IntersectionObserver" in window) {
            // Dự phòng cho F5 / trình duyệt khôi phục vị trí cuộn: các phần tử đang
            // nằm trong hoặc sát màn hình phải hiện ngay, không bị kẹt opacity: 0.
            const revealVisible = () => {
                const viewportH = window.innerHeight || document.documentElement.clientHeight;
                document.querySelectorAll(".fx-reveal:not(.fx-in)").forEach((el) => {
                    const rect = el.getBoundingClientRect();
                    if (rect.top < viewportH + 180 && rect.bottom > -180) {
                        el.classList.add("fx-in");
                        if (io) io.unobserve(el);
                    }
                });
            };

            io = new IntersectionObserver(
                (entries) => {
                    entries.forEach((en) => {
                        if (en.isIntersecting) {
                            en.target.classList.add("fx-in");
                            io.unobserve(en.target);
                        }
                    });
                },
                // Nạp hiệu ứng sớm hơn một chút để tránh vùng trắng khi vừa F5.
                { threshold: 0.01, rootMargin: "220px 0px 220px 0px" }
            );
            const scan = () => {
                document.querySelectorAll(REVEAL_SELECTORS).forEach((el) => {
                    if (el.dataset.fxSeen) return;
                    el.dataset.fxSeen = "1";
                    const sibs = el.parentElement ? Array.from(el.parentElement.children) : [];
                    const idx = Math.max(0, sibs.indexOf(el));
                    el.style.setProperty("--fx-d", `${Math.min(idx, 7) * 70}ms`);
                    el.classList.add("fx-reveal");
                    io.observe(el);
                });
                // Đo lại sau khi trình duyệt đã bố trí layout, đặc biệt sau F5.
                requestAnimationFrame(revealVisible);
            };
            scan();
            let raf = 0;
            const mo = new MutationObserver(() => {
                cancelAnimationFrame(raf);
                raf = requestAnimationFrame(scan);
            });
            const onPageShow = () => requestAnimationFrame(() => requestAnimationFrame(revealVisible));
            window.addEventListener("pageshow", onPageShow);
            window.addEventListener("resize", revealVisible, { passive: true });
            const fallbackTimer = window.setTimeout(revealVisible, 700);
            mo.observe(document.body, { childList: true, subtree: true });
            cleanups.push(() => {
                cancelAnimationFrame(raf);
                window.clearTimeout(fallbackTimer);
                window.removeEventListener("pageshow", onPageShow);
                window.removeEventListener("resize", revealVisible);
                mo.disconnect();
                io.disconnect();
            });
        }

        /* ---------- Nghiêng 3D + ánh sáng theo chuột; glow + parallax ở hero ---------- */
        let lastTilt = null;
        let lastHero = null;
        let frame = 0;
        const resetTilt = (el) => {
            if (!el) return;
            el.style.setProperty("--rx", "0deg");
            el.style.setProperty("--ry", "0deg");
        };
        const onMove = (e) => {
            if (e.pointerType && e.pointerType !== "mouse") return;
            const { target, clientX, clientY } = e;
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(() => {
                const tilt = target.closest?.(".fx-tilt");
                if (lastTilt && lastTilt !== tilt) resetTilt(lastTilt);
                lastTilt = tilt || null;
                if (tilt) {
                    const r = tilt.getBoundingClientRect();
                    const px = (clientX - r.left) / r.width;
                    const py = (clientY - r.top) / r.height;
                    const max = tilt.classList.contains("fx-tilt-soft") ? 4 : 7;
                    tilt.style.setProperty("--rx", `${((0.5 - py) * max).toFixed(2)}deg`);
                    tilt.style.setProperty("--ry", `${((px - 0.5) * max * 1.3).toFixed(2)}deg`);
                    tilt.style.setProperty("--gx", `${(px * 100).toFixed(1)}%`);
                    tilt.style.setProperty("--gy", `${(py * 100).toFixed(1)}%`);
                }

                const hero = target.closest?.(".fx-hero");
                if (lastHero && lastHero !== hero) {
                    lastHero.style.setProperty("--px", "0");
                    lastHero.style.setProperty("--py", "0");
                }
                lastHero = hero || null;
                if (hero) {
                    const r = hero.getBoundingClientRect();
                    const px = (clientX - r.left) / r.width;
                    const py = (clientY - r.top) / r.height;
                    hero.style.setProperty("--mx", `${(px * 100).toFixed(1)}%`);
                    hero.style.setProperty("--my", `${(py * 100).toFixed(1)}%`);
                    hero.style.setProperty("--px", ((px - 0.5) * 2).toFixed(3));
                    hero.style.setProperty("--py", ((py - 0.5) * 2).toFixed(3));
                }
            });
        };
        const onLeaveDoc = () => {
            resetTilt(lastTilt);
            lastTilt = null;
        };
        document.addEventListener("pointermove", onMove, { passive: true });
        document.addEventListener("pointerleave", onLeaveDoc);
        cleanups.push(() => {
            cancelAnimationFrame(frame);
            document.removeEventListener("pointermove", onMove);
            document.removeEventListener("pointerleave", onLeaveDoc);
        });

        return () => cleanups.forEach((f) => f());
    }, []);
}

/* ---------- Thanh tiến trình cuộn + nút lên đầu trang ---------- */
export function FxChrome() {
    const rootRef = useRef(null);
    const [hien, setHien] = useState(false);

    useEffect(() => {
        let raf = 0;
        const capNhat = () => {
            raf = 0;
            const root = rootRef.current;
            if (!root) return;
            const coStore = !!document.querySelector(".fshop");
            root.style.display = coStore ? "" : "none";
            const h = document.documentElement;
            const max = Math.max(1, h.scrollHeight - h.clientHeight);
            const p = Math.min(1, Math.max(0, window.scrollY / max));
            root.style.setProperty("--p", p.toFixed(4));
            setHien(window.scrollY > 640);
        };
        const onScroll = () => { if (!raf) raf = requestAnimationFrame(capNhat); };
        capNhat();
        window.addEventListener("scroll", onScroll, { passive: true });
        window.addEventListener("resize", onScroll);
        return () => {
            if (raf) cancelAnimationFrame(raf);
            window.removeEventListener("scroll", onScroll);
            window.removeEventListener("resize", onScroll);
        };
    }, []);

    return (
        <div ref={rootRef} className="fx-chrome" style={{ "--p": 0 }}>
            <div className="fx-progress" aria-hidden="true"><i /></div>
            <button
                type="button"
                className={`fx-top${hien ? " show" : ""}`}
                aria-label="Lên đầu trang"
                onClick={() => window.scrollTo({ top: 0, behavior: giamChuyenDong() ? "auto" : "smooth" })}
            >
                <svg viewBox="0 0 48 48" className="fx-top-ring" aria-hidden="true">
                    <circle cx="24" cy="24" r="21" />
                    <circle cx="24" cy="24" r="21" className="bar" />
                </svg>
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 14 6-6 6 6" /></svg>
            </button>
        </div>
    );
}

/* ---------- Số đếm chạy khi cuộn tới ---------- */
export function CountUp({ to = 0, suffix = "", duration = 1400 }) {
    const ref = useRef(null);
    const [val, setVal] = useState(giamChuyenDong() ? to : 0);

    useEffect(() => {
        if (giamChuyenDong() || !ref.current || !("IntersectionObserver" in window)) {
            setVal(to);
            return undefined;
        }
        let raf = 0;
        const io = new IntersectionObserver(([en]) => {
            if (!en.isIntersecting) return;
            io.disconnect();
            const t0 = performance.now();
            const tick = (t) => {
                const k = Math.min(1, (t - t0) / duration);
                const ease = 1 - Math.pow(1 - k, 3);
                setVal(Math.round(to * ease));
                if (k < 1) raf = requestAnimationFrame(tick);
            };
            raf = requestAnimationFrame(tick);
        }, { threshold: 0.4 });
        io.observe(ref.current);
        return () => { io.disconnect(); cancelAnimationFrame(raf); };
    }, [to, duration]);

    return <span ref={ref} className="fx-count-up">{val}{suffix}</span>;
}

/* ---------- Ảnh sản phẩm bay vào giỏ hàng ---------- */
export function bayVaoGio(imgEl) {
    if (giamChuyenDong() || !imgEl || typeof imgEl.getBoundingClientRect !== "function") return;
    const dich = document.querySelector(".fx-cart-btn");
    if (!dich) return;
    const a = imgEl.getBoundingClientRect();
    const b = dich.getBoundingClientRect();
    if (!a.width || !b.width) return;

    const size = Math.min(160, a.width);
    const bay = document.createElement("img");
    bay.src = imgEl.currentSrc || imgEl.src;
    bay.alt = "";
    bay.className = "fx-fly";
    Object.assign(bay.style, {
        position: "fixed",
        left: `${a.left + a.width / 2 - size / 2}px`,
        top: `${a.top + a.height / 2 - size / 2}px`,
        width: `${size}px`,
        height: `${size}px`,
        objectFit: "cover",
        borderRadius: "18px",
        zIndex: 3000,
        pointerEvents: "none",
        boxShadow: "0 20px 50px rgba(255,45,61,.45)",
    });
    document.body.appendChild(bay);

    const dx = b.left + b.width / 2 - (a.left + a.width / 2);
    const dy = b.top + b.height / 2 - (a.top + a.height / 2);
    const anim = bay.animate(
        [
            { transform: "translate(0,0) scale(1) rotate(0deg)", opacity: 1, offset: 0 },
            { transform: `translate(${dx * 0.55}px, ${dy * 0.55 - 90}px) scale(.62) rotate(-12deg)`, opacity: 1, offset: 0.55 },
            { transform: `translate(${dx}px, ${dy}px) scale(.08) rotate(-24deg)`, opacity: 0.2, offset: 1 },
        ],
        { duration: 820, easing: "cubic-bezier(.5,0,.75,.2)" }
    );
    anim.onfinish = () => {
        bay.remove();
        dich.classList.remove("fx-jolt");
        void dich.offsetWidth;
        dich.classList.add("fx-jolt");
    };
}

/* ---------- Icon SVG ---------- */
const base = {
    viewBox: "0 0 24 24",
    width: 20,
    height: 20,
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": true,
    focusable: "false",
};
const mk = (children, extra = {}) => (props) => <svg {...base} {...extra} {...props}>{children}</svg>;

export const Ic = {
    search: mk(<><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></>),
    heart: mk(<path d="M12 20.5s-7.5-4.6-9.2-9.3C1.7 8 3.6 4.8 7 4.8c2 0 3.5 1.1 5 3 1.5-1.9 3-3 5-3 3.4 0 5.3 3.2 4.2 6.4-1.7 4.7-9.2 9.3-9.2 9.3Z" />),
    heartFill: mk(<path d="M12 20.5s-7.5-4.6-9.2-9.3C1.7 8 3.6 4.8 7 4.8c2 0 3.5 1.1 5 3 1.5-1.9 3-3 5-3 3.4 0 5.3 3.2 4.2 6.4-1.7 4.7-9.2 9.3-9.2 9.3Z" />, { fill: "currentColor" }),
    box: mk(<><path d="M21 8 12 3 3 8v8l9 5 9-5V8Z" /><path d="m3 8 9 5 9-5M12 13v8" /></>),
    cart: mk(<><circle cx="9" cy="20" r="1.4" /><circle cx="18" cy="20" r="1.4" /><path d="M2.5 3.5H5l2.4 11.2a1.5 1.5 0 0 0 1.5 1.2h8.6a1.5 1.5 0 0 0 1.5-1.1L21 8H6" /></>),
    user: mk(<><circle cx="12" cy="8" r="4" /><path d="M4 21c.8-4 4-6 8-6s7.2 2 8 6" /></>),
    arrow: mk(<path d="M5 12h14m-6-6 6 6-6 6" />),
    chevL: mk(<path d="m15 5-7 7 7 7" />, { strokeWidth: 2.4 }),
    chevR: mk(<path d="m9 5 7 7-7 7" />, { strokeWidth: 2.4 }),
    truck: mk(<><path d="M2 6.5h12V17H2zM14 10h4.5l3 3.2V17H14" /><circle cx="7" cy="18" r="1.8" /><circle cx="17.5" cy="18" r="1.8" /></>),
    shield: mk(<><path d="M12 3 4.5 6v5.5c0 4.5 3.1 8 7.5 9.5 4.4-1.5 7.5-5 7.5-9.5V6L12 3Z" /><path d="m8.8 12.2 2.3 2.3 4.2-4.6" /></>),
    refresh: mk(<><path d="M20 11a8 8 0 0 0-14.5-4.2L4 8.5" /><path d="M4 4v4.5h4.5" /><path d="M4 13a8 8 0 0 0 14.5 4.2L20 15.5" /><path d="M20 20v-4.5h-4.5" /></>),
    lock: mk(<><rect x="4.5" y="10.5" width="15" height="10" rx="2.5" /><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" /></>),
    eye: mk(<><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></>),
    flame: mk(<path d="M12 22c4 0 7-2.8 7-6.8 0-2.6-1.4-4.4-2.8-6-.5 1.4-1.4 2.2-2.4 2.6.3-3.2-.9-6.6-4.3-8.8.2 3-1.3 4.7-2.7 6.4C5.5 11 5 12.6 5 14.8 5 19 8 22 12 22Z" />, { fill: "currentColor", strokeWidth: 1.2 }),
    logout: mk(<><path d="M9 4H5.5A1.5 1.5 0 0 0 4 5.5v13A1.5 1.5 0 0 0 5.5 20H9" /><path d="m16 8 4 4-4 4M20 12H9" /></>),
};
