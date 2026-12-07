// Giới hạn số từ cho nội dung đánh giá / phản hồi (dùng chung khách, nhân viên, admin).
export const TOI_DA_TU = 150;

/** Đếm số từ: các cụm ký tự cách nhau bởi khoảng trắng. */
export function demTu(text) {
    const t = (text || "").trim();
    return t ? t.split(/\s+/).length : 0;
}

/** Cắt chuỗi, chỉ giữ tối đa `max` từ đầu tiên (giữ nguyên khoảng trắng bên trong). */
export function catTu(text, max = TOI_DA_TU) {
    const s = text || "";
    let dem = 0;
    const re = /\S+/g;
    let m;
    while ((m = re.exec(s)) !== null) {
        dem += 1;
        if (dem === max) return s.slice(0, m.index + m[0].length);
    }
    return s;
}
