package com.example.bangiay.service.tryon;

/**
 * Các loại lỗi của tính năng thử giày AI.
 *
 * <p>Mỗi mã lỗi mang sẵn:
 * <ul>
 *   <li>{@code httpStatus}: HTTP status trả về cho frontend.</li>
 *   <li>{@code fallbackAllowed}: có nên thử provider khác (vd: fal -> Gemini) khi gặp lỗi này không.
 *       Lỗi do ẢNH của người dùng (ảnh hỏng, vi phạm chính sách nội dung) thì KHÔNG fallback,
 *       vì đổi provider cũng không khá hơn mà còn tốn thêm tiền.</li>
 *   <li>{@code providerLevel}: lỗi mang tính toàn provider (hết credit, sai key, bị giới hạn tốc độ).
 *       Khi gặp lỗi này không cần thử tiếp các model còn lại của CÙNG provider, nhảy sang provider kế tiếp luôn.</li>
 *   <li>{@code defaultUserMessage}: câu thông báo thân thiện cho KHÁCH HÀNG (không lộ tên nhà cung cấp, key, số dư...).
 *       Chi tiết kỹ thuật chỉ ghi vào log.</li>
 * </ul>
 */
public enum TryOnErrorCode {

    /** Dữ liệu gửi lên không hợp lệ (thiếu ảnh, sai định dạng, quá dung lượng...). */
    INVALID_INPUT(400, false, false,
            "Ảnh hoặc dữ liệu gửi lên chưa hợp lệ. Vui lòng thử lại."),

    /** Không có sản phẩm tương ứng productId. */
    PRODUCT_NOT_FOUND(404, false, false,
            "Không tìm thấy sản phẩm."),

    /** Người dùng bấm thử quá nhiều lần trong một khoảng thời gian (chống spam, bảo vệ credit). */
    USER_LIMIT(429, false, false,
            "Bạn đã thử giày quá nhiều lần. Vui lòng đợi một lúc rồi thử lại."),

    /** AI từ chối xử lý ảnh (ảnh quá nhỏ/hỏng, vi phạm chính sách nội dung...). */
    IMAGE_REJECTED(422, false, false,
            "AI không xử lý được ảnh này. Hãy thử ảnh khác, rõ nét và nhìn thấy chân."),

    /** Chưa cấu hình key hoặc key sai/bị khóa. */
    NOT_CONFIGURED(503, true, true,
            "Tính năng thử giày AI tạm thời chưa khả dụng. Vui lòng quay lại sau."),

    /** Hết credit / hết hạn mức / chưa bật thanh toán. */
    OUT_OF_CREDIT(503, true, true,
            "Tính năng thử giày AI tạm hết lượt sử dụng. Vui lòng quay lại sau."),

    /** Nhà cung cấp AI giới hạn tốc độ (HTTP 429) hoặc quá tải. */
    RATE_LIMITED(429, true, true,
            "Hệ thống AI đang quá tải. Vui lòng thử lại sau ít phút."),

    /** Quá thời gian chờ AI xử lý. */
    TIMEOUT(504, true, false,
            "AI xử lý quá lâu. Vui lòng thử lại."),

    /** Lỗi khác từ phía nhà cung cấp AI (5xx, lỗi mạng, phản hồi sai định dạng...). */
    UPSTREAM_ERROR(502, true, false,
            "Dịch vụ AI đang gặp sự cố. Vui lòng thử lại sau."),

    /** AI trả về thành công nhưng không có ảnh kết quả. */
    NO_IMAGE(502, true, false,
            "AI không tạo được ảnh. Hãy thử ảnh khác, nhìn rõ chân hơn.");

    private final int httpStatus;
    private final boolean fallbackAllowed;
    private final boolean providerLevel;
    private final String defaultUserMessage;

    TryOnErrorCode(int httpStatus, boolean fallbackAllowed, boolean providerLevel, String defaultUserMessage) {
        this.httpStatus = httpStatus;
        this.fallbackAllowed = fallbackAllowed;
        this.providerLevel = providerLevel;
        this.defaultUserMessage = defaultUserMessage;
    }

    public int httpStatus() { return httpStatus; }

    public boolean isFallbackAllowed() { return fallbackAllowed; }

    public boolean isProviderLevel() { return providerLevel; }

    public String defaultUserMessage() { return defaultUserMessage; }
}
