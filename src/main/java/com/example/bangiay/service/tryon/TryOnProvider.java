package com.example.bangiay.service.tryon;

/**
 * Một nhà cung cấp AI tạo ảnh thử giày (fal.ai, Gemini, Replicate...).
 *
 * <p><b>Cách thêm provider mới</b> (vd: Replicate): tạo class {@code @Component} implements interface này,
 * trả {@link #name()} = "replicate", rồi thêm tên đó vào {@code tryon.providers} trong application.properties.
 * {@code AiTryOnService} sẽ tự động dùng theo đúng thứ tự khai báo.
 */
public interface TryOnProvider {

    /** Tên ngắn, viết thường, dùng trong cấu hình {@code tryon.providers}. */
    String name();

    /** Provider đã có đủ cấu hình (API key...) để gọi chưa. Nếu false, service sẽ bỏ qua provider này. */
    boolean isConfigured();

    /**
     * Tạo ảnh thử giày.
     *
     * @throws TryOnException khi thất bại; {@link TryOnErrorCode} cho biết có nên fallback sang provider khác không.
     */
    TryOnResult generate(TryOnRequest request) throws TryOnException;
}
