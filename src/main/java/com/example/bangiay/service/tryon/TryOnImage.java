package com.example.bangiay.service.tryon;

import java.util.Base64;

/**
 * Một ảnh trong bộ nhớ: bytes + MIME type (image/jpeg | image/png | image/webp).
 *
 * <p>Lưu ý: record chứa mảng byte nên equals/hashCode so sánh theo tham chiếu mảng, không dùng làm key map.
 */
public record TryOnImage(byte[] bytes, String mimeType) {

    /** Base64 thuần (không có tiền tố data:). */
    public String toBase64() {
        return Base64.getEncoder().encodeToString(bytes);
    }

    /** Data URI dạng {@code data:image/png;base64,....}, fal.ai chấp nhận thay cho URL ảnh. */
    public String toDataUri() {
        return "data:" + mimeType + ";base64," + toBase64();
    }

    /**
     * Nhận diện định dạng ảnh THẬT dựa vào "magic bytes" (không tin Content-Type do client gửi).
     *
     * @return image/jpeg | image/png | image/webp, hoặc {@code null} nếu không phải định dạng hỗ trợ.
     */
    public static String sniffMime(byte[] b) {
        if (b == null || b.length < 12) return null;
        // JPEG: FF D8 FF
        if ((b[0] & 0xFF) == 0xFF && (b[1] & 0xFF) == 0xD8 && (b[2] & 0xFF) == 0xFF) {
            return "image/jpeg";
        }
        // PNG: 89 50 4E 47
        if ((b[0] & 0xFF) == 0x89 && b[1] == 'P' && b[2] == 'N' && b[3] == 'G') {
            return "image/png";
        }
        // WEBP: "RIFF" .... "WEBP"
        if (b[0] == 'R' && b[1] == 'I' && b[2] == 'F' && b[3] == 'F'
                && b[8] == 'W' && b[9] == 'E' && b[10] == 'B' && b[11] == 'P') {
            return "image/webp";
        }
        return null;
    }
}
