// Giới hạn nội dung đánh giá / phản hồi: tối đa 150 ký tự (dùng chung khách, nhân viên, admin).
export const TOI_DA_KY_TU = 150;
// Giữ tên cũ để các file khác import không bị lỗi.
export const TOI_DA_TU = TOI_DA_KY_TU;

/** Đếm số ký tự. */
export function demTu(text) {
    return (text || "").length;
}

/** Cắt chuỗi về tối đa `max` ký tự. */
export function catTu(text, max = TOI_DA_KY_TU) {
    const s = text || "";
    return s.length > max ? s.slice(0, max) : s;
}

/** true nếu vượt giới hạn. */
export function vuotGioiHan(text, max = TOI_DA_KY_TU) {
    return (text || "").length > max;
}
