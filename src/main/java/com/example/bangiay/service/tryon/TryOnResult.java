package com.example.bangiay.service.tryon;

/**
 * Kết quả provider trả về.
 *
 * @param image    ảnh kết quả (bytes + mime)
 * @param provider tên provider đã tạo ảnh (fal | gemini | ...), dùng để log/debug
 * @param model    model cụ thể đã dùng
 */
public record TryOnResult(TryOnImage image, String provider, String model) {
}
