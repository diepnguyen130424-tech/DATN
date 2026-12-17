/* ============================================================
   CẬP NHẬT TỰ ĐỘNG (REALTIME) – KHÔNG CẦN LOAD LẠI TRANG
   ------------------------------------------------------------
   Cách hoạt động:
   1. Backend phát sự kiện SSE "data-changed" (chỉ chứa tên chủ đề, vd "hoa-don", "san-pham")
      mỗi khi có thao tác ghi thành công (thêm / sửa / xóa / đổi trạng thái...).
   2. Module này giữ MỘT kết nối SSE duy nhất, gộp các sự kiện dồn dập, rồi gọi lại
      đúng các hàm tải dữ liệu đã đăng ký cho chủ đề đó.
   3. Thao tác của chính tab này cũng được báo ngay (không chờ mạng), nên người thao tác
      thấy kết quả gần như tức thì; SSE lo phần các tab / người dùng khác.

   Cách dùng trong component:
       useLiveRefresh(() => taiDanhSach(true), ["hoa-don"]);        // gọi lại khi chủ đề đổi
       const tick = useLiveTick(["hoa-don"]);                          // số tăng dần, đưa vào deps của useEffect
   ============================================================ */
import { useEffect, useRef, useState } from "react";

const API = "http://localhost:8080/api";
const GOP_MS = 300;            // gộp các sự kiện đến liên tiếp trong 300ms
const NOI_LAI_MS = 3000;       // mất kết nối thì thử nối lại sau 3 giây

export const CLIENT_ID = (() => {
    try {
        return (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2)).replace(/[^A-Za-z0-9_-]/g, "");
    } catch {
        return String(Date.now());
    }
})();

/* ---- Ánh xạ đường dẫn -> chủ đề (khớp với RealtimeBroadcastFilter ở backend) ---- */
const BO_QUA = new Set(["realtime", "auth", "ai", "ai-size", "ship", "upload", "gio-hang", "yeu-thich", "dia-chi", "chat"]);
const LIEN_QUAN = {
    "hoa-don": ["san-pham", "kho", "dashboard", "thong-bao", "khach-hang", "ma-giam-gia", "doi-tra"],
    "sepay": ["hoa-don", "dashboard", "thong-bao", "san-pham", "kho"],
    "san-pham": ["kho", "dashboard"],
    "san-pham-chi-tiet": ["san-pham", "kho", "dashboard"],
    "kho": ["san-pham", "dashboard"],
    "khach-hang": ["dashboard"],
    "hang-khach-hang": ["khach-hang"],
    "danh-muc": ["san-pham"],
    "thuong-hieu": ["san-pham"],
    "kich-co": ["san-pham"],
    "mau-sac": ["san-pham"],
    "chuong-trinh-giam-gia": ["san-pham"],
    "danh-gia": ["san-pham"],
    "doi-tra": ["hoa-don", "kho", "san-pham", "dashboard", "thong-bao"],
};
function chuDeTuUrl(url) {
    if (typeof url !== "string" || !url.startsWith(API + "/")) return null;
    const path = url.slice(API.length + 1).split("?")[0];
    const chinh = path.split("/")[0];
    if (!chinh || BO_QUA.has(chinh)) return null;
    if (path.endsWith("/giu-hang") || path.endsWith("/nha-hang")) return null; // POS bấm liên tục
    return [chinh, ...(LIEN_QUAN[chinh] || [])];
}

/* ---- Đăng ký lắng nghe ---- */
const listeners = new Set(); // { topics:Set<string>|null, fn }
let cho = new Set();         // chủ đề đang chờ phát
let timer = null;

function phatCho() {
    timer = null;
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return; // tab ẩn: giữ lại, phát khi quay lại
    const topics = cho;
    cho = new Set();
    if (topics.size === 0) return;
    listeners.forEach((l) => {
        if (!topics.has("*") && l.topics && ![...topics].some((t) => l.topics.has(t))) return;
        try {
            const kq = l.fn();
            if (kq && typeof kq.catch === "function") kq.catch(() => {});
        } catch { /* bỏ qua lỗi của từng nơi nghe */ }
    });
}

function baoThayDoi(topics) {
    topics.forEach((t) => cho.add(t));
    if (!timer) timer = setTimeout(phatCho, GOP_MS);
}

/** Đăng ký nghe các chủ đề (null = mọi chủ đề). Trả về hàm hủy đăng ký. */
export function subscribe(topics, fn) {
    const item = { topics: topics ? new Set(topics) : null, fn };
    listeners.add(item);
    moKenhSse();
    return () => {
        listeners.delete(item);
        if (listeners.size === 0) dongKenhSse();
    };
}

/* ---- Kênh SSE duy nhất ---- */
let es = null;
let daTungMo = false;
let timerNoiLai = null;

function moKenhSse() {
    if (es || typeof EventSource === "undefined") return;
    try {
        es = new EventSource(`${API}/realtime/stream`);
        es.addEventListener("data-changed", (e) => {
            try {
                const d = JSON.parse(e.data);
                if (d.origin && d.origin === CLIENT_ID) return; // do chính tab này gây ra: đã được báo cục bộ
                if (Array.isArray(d.topics)) baoThayDoi(d.topics);
            } catch { /* bỏ qua */ }
        });
        es.onopen = () => {
            // Nối lại sau khi mất kết nối: có thể đã lỡ sự kiện -> đồng bộ lại tất cả
            if (daTungMo) baoThayDoi(["*"]);
            daTungMo = true;
        };
        es.onerror = () => {
            // EventSource tự nối lại; nếu trình duyệt đã đóng hẳn thì tự mở lại sau vài giây
            if (es && es.readyState === 2) {
                es = null;
                clearTimeout(timerNoiLai);
                timerNoiLai = setTimeout(() => { if (listeners.size > 0) moKenhSse(); }, NOI_LAI_MS);
            }
        };
    } catch (e) {
        console.warn("Không mở được kênh cập nhật tự động:", e);
    }
}

function dongKenhSse() {
    clearTimeout(timerNoiLai);
    if (es) { es.close(); es = null; }
}

if (typeof document !== "undefined") {
    let anLuc = 0;
    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") { anLuc = Date.now(); return; }
        // Quay lại tab: nếu có sự kiện bị giữ lại thì phát; nếu ẩn lâu (có thể lỡ sự kiện) thì làm mới tất cả
        if (anLuc && Date.now() - anLuc > 30000) baoThayDoi(["*"]);
        else if (cho.size) phatCho();
        anLuc = 0;
    });
}

/* ---- Báo ngay các thao tác ghi của chính tab này (bọc window.fetch một lần) ---- */
if (typeof window !== "undefined" && !window.__fshopRealtimeFetch) {
    window.__fshopRealtimeFetch = true;
    const fetchGoc = window.fetch.bind(window);
    window.fetch = (input, init) => {
        let url = typeof input === "string" ? input : input?.url;
        const method = String(init?.method || (typeof input !== "string" && input?.method) || "GET").toUpperCase();
        const laGhi = method !== "GET" && method !== "HEAD" && method !== "OPTIONS";
        const chuDe = laGhi ? chuDeTuUrl(url) : null;
        if (!chuDe) return fetchGoc(input, init);

        // Gắn mã tab để server/SSE không báo ngược lại chính tab này
        let init2 = init;
        try {
            const h = new Headers(init?.headers || (typeof input !== "string" ? input?.headers : undefined));
            h.set("X-Client-Id", CLIENT_ID);
            init2 = { ...(init || {}), headers: h };
        } catch { /* giữ nguyên */ }

        return fetchGoc(input, init2).then((res) => {
            if (res && res.ok) baoThayDoi(chuDe);
            return res;
        });
    };
}

/* ---- Hook cho component ---- */

/**
 * Gọi lại `fn` mỗi khi một trong các chủ đề thay đổi (không gọi lúc mount).
 * `fn` luôn là bản mới nhất (không bị dính state cũ).
 */
export function useLiveRefresh(fn, topics, enabled = true) {
    const ref = useRef(fn);
    useEffect(() => { ref.current = fn; });
    const key = topics ? topics.join("|") : "*";
    useEffect(() => {
        if (!enabled) return undefined;
        return subscribe(topics, () => ref.current && ref.current());
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key, enabled]);
}

/** Trả về số tăng dần mỗi khi chủ đề đổi – đưa vào mảng deps của useEffect để tự tải lại. */
export function useLiveTick(topics, enabled = true) {
    const [tick, setTick] = useState(0);
    useLiveRefresh(() => setTick((n) => n + 1), topics, enabled);
    return tick;
}
