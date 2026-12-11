package com.example.bangiay.service.tryon;

/**
 * Lỗi nghiệp vụ của tính năng thử giày AI.
 *
 * <ul>
 *   <li>{@link #getMessage()}: mô tả KỸ THUẬT (cho log / dev), có thể chứa thông tin nhà cung cấp.</li>
 *   <li>{@link #getUserMessage()}: câu thông báo cho KHÁCH HÀNG, an toàn để hiển thị lên giao diện.</li>
 * </ul>
 *
 * Là unchecked exception để code gọn; controller sẽ bắt và đổi thành HTTP response.
 */
public class TryOnException extends RuntimeException {

    private static final long serialVersionUID = 1L;

    private final TryOnErrorCode code;
    private final String userMessage;

    public TryOnException(TryOnErrorCode code, String detail) {
        this(code, null, detail, null);
    }

    public TryOnException(TryOnErrorCode code, String detail, Throwable cause) {
        this(code, null, detail, cause);
    }

    public TryOnException(TryOnErrorCode code, String userMessage, String detail, Throwable cause) {
        super(detail, cause);
        this.code = code;
        this.userMessage = (userMessage != null && !userMessage.isBlank())
                ? userMessage
                : code.defaultUserMessage();
    }

    /** Lỗi dữ liệu đầu vào, câu thông báo viết sẵn cho người dùng. */
    public static TryOnException badInput(String userMessage) {
        return new TryOnException(TryOnErrorCode.INVALID_INPUT, userMessage, userMessage, null);
    }

    public TryOnErrorCode getCode() { return code; }

    public String getUserMessage() { return userMessage; }
}
