package com.example.bangiay.service;

import com.example.bangiay.controller.UploadController;
import com.example.bangiay.entity.SanPham;
import com.example.bangiay.repository.SanPhamRepository;
import com.example.bangiay.service.tryon.TryOnErrorCode;
import com.example.bangiay.service.tryon.TryOnException;
import com.example.bangiay.service.tryon.TryOnImage;
import com.example.bangiay.service.tryon.TryOnProvider;
import com.example.bangiay.service.tryon.TryOnRequest;
import com.example.bangiay.service.tryon.TryOnResult;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Điều phối tính năng thử giày AI (Virtual Try-On).
 *
 * <p>Service này KHÔNG gọi API AI trực tiếp. Nó chỉ:
 * <ol>
 *   <li>Kiểm tra ảnh người dùng và tìm sản phẩm trong DB.</li>
 *   <li>Tải ảnh sản phẩm (từ thư mục uploads hoặc URL).</li>
 *   <li>Gọi lần lượt các {@link TryOnProvider} theo thứ tự {@code tryon.providers}
 *       (mặc định: fal.ai trước, Gemini sau); provider nào lỗi "đáng fallback" thì chuyển sang provider kế tiếp.</li>
 *   <li>Trả kết quả đúng định dạng frontend đang dùng: {@code imageBase64}, {@code mimeType}, ...</li>
 * </ol>
 * Việc gọi từng nhà cung cấp nằm trong package {@code service.tryon} (FalTryOnProvider, GeminiTryOnProvider).
 */
@Service
public class AiTryOnService {

    private static final Logger log = LoggerFactory.getLogger(AiTryOnService.class);

    /** Ảnh sản phẩm tải về tối đa 10MB. */
    private static final long MAX_PRODUCT_IMAGE_BYTES = 10L * 1024 * 1024;

    /**
     * Prompt gửi cho model sinh ảnh. Viết bằng tiếng Anh vì các model edit ảnh hiểu chỉ dẫn tiếng Anh tốt hơn.
     * Thứ tự ảnh gửi đi cố định: Ảnh 1 = người dùng, Ảnh 2 = giày (xem FalTryOnProvider / GeminiTryOnProvider).
     */
    static final String PROMPT = """
            You are a photo-realistic virtual shoe try-on editor.

            Inputs:
            - Image 1: a photo of a person (the customer).
            - Image 2: a product photo of a pair of shoes.

            Task: edit Image 1 so that the person is wearing the exact shoes from Image 2.

            Rules:
            1. Keep the person's face, body, pose, clothing, background, camera angle and lighting from Image 1 unchanged. Only the footwear area may change.
            2. The shoes must match Image 2 exactly: same model, shape, colors, materials, logos, laces and sole. Do not redesign, recolor or invent details.
            3. Replace the shoes currently visible in Image 1 (or put the shoes on bare or socked feet) with correct scale, perspective, foot orientation and natural contact shadows on the ground.
            4. If the feet are only partly visible, infer the missing part naturally. If they are not visible at all, place the shoes at the most plausible position without changing anything else.
            5. Output exactly one photo-realistic image. No text, borders, watermarks or collage.
            """;

    private final SanPhamRepository sanPhamRepository;
    private final List<TryOnProvider> providers;
    private final String backendBaseUrl;
    private final String frontendBaseUrl;
    private final Path frontendPublicRoot;

    private final HttpClient httpClient = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(10))
            .followRedirects(HttpClient.Redirect.NORMAL)
            .build();

    /**
     * @param allProviders   Spring tự gom mọi bean TryOnProvider (fal, gemini, và provider bạn thêm sau này)
     * @param providerOrder  thứ tự ưu tiên, vd "fal,gemini"; provider không có trong danh sách sẽ không được dùng
     * @param backendBaseUrl địa chỉ backend, dùng khi ảnh sản phẩm là đường dẫn tương đối mà không nằm trong thư mục uploads
     */
    public AiTryOnService(
            SanPhamRepository sanPhamRepository,
            List<TryOnProvider> allProviders,
            @Value("${tryon.providers:fal,gemini}") String providerOrder,
            @Value("${app.backend.url:http://localhost:8080}") String backendBaseUrl,
            @Value("${app.frontend.url:http://localhost:5173}") String frontendBaseUrl,
            @Value("${app.frontend.public-dir:frontend/public}") String frontendPublicDir) {
        this.sanPhamRepository = sanPhamRepository;
        this.backendBaseUrl = backendBaseUrl.endsWith("/")
                ? backendBaseUrl.substring(0, backendBaseUrl.length() - 1) : backendBaseUrl;
        this.frontendBaseUrl = frontendBaseUrl.endsWith("/")
                ? frontendBaseUrl.substring(0, frontendBaseUrl.length() - 1) : frontendBaseUrl;
        this.frontendPublicRoot = Paths.get(frontendPublicDir).toAbsolutePath().normalize();

        List<TryOnProvider> ordered = new ArrayList<>();
        for (String name : providerOrder.split(",")) {
            String n = name.trim();
            if (n.isEmpty()) continue;
            allProviders.stream().filter(p -> p.name().equalsIgnoreCase(n)).findFirst()
                    .ifPresentOrElse(ordered::add,
                            () -> log.warn("tryon.providers có tên '{}' nhưng không có provider tương ứng, bỏ qua.", n));
        }
        this.providers = List.copyOf(ordered);
        log.info("Thử giày AI: thứ tự provider = {}", providers.stream()
                .map(p -> p.name() + (p.isConfigured() ? "" : "(chưa có key)")).toList());
    }

    /**
     * Tạo ảnh thử giày: ảnh người dùng + ảnh sản phẩm -> ảnh người đó đang mang đôi giày.
     *
     * @param userImage bytes ảnh người dùng
     * @param userMime  Content-Type client khai báo (chỉ để tham khảo; định dạng thật được nhận diện từ nội dung ảnh)
     * @param productId id sản phẩm
     * @return map: imageBase64, mimeType, tenSanPham, productId, provider
     * @throws TryOnException có {@code getUserMessage()} an toàn để hiển thị cho khách
     */
    public Map<String, Object> tryOn(byte[] userImage, String userMime, Long productId) {
        return tryOn(userImage, userMime, productId, null);
    }

    /**
     * @param imageHint đường dẫn ảnh sản phẩm mà frontend đang hiển thị (vd /images/products/..., /uploads/san-pham/...).
     *                  Chỉ dùng làm phương án dự phòng khi ảnh trong DB trống/không tải được.
     */
    public Map<String, Object> tryOn(byte[] userImage, String userMime, Long productId, String imageHint) {
        // 1) Kiểm tra đầu vào
        if (productId == null) {
            throw TryOnException.badInput("Thiếu mã sản phẩm.");
        }
        if (userImage == null || userImage.length == 0) {
            throw TryOnException.badInput("Ảnh của bạn đang trống.");
        }
        String userRealMime = TryOnImage.sniffMime(userImage);
        if (userRealMime == null) {
            throw TryOnException.badInput("File tải lên không phải ảnh JPG, PNG hoặc WEBP hợp lệ.");
        }

        SanPham sp = sanPhamRepository.findById(productId)
                .orElseThrow(() -> new TryOnException(TryOnErrorCode.PRODUCT_NOT_FOUND,
                        "Không tìm thấy sản phẩm #" + productId));

        // 2) Tải ảnh sản phẩm: ưu tiên ảnh trong DB, không được thì dùng ảnh frontend đang hiển thị
        TryOnImage product = resolveProductImage(sp.getHinhAnh(), imageHint);
        TryOnImage user = new TryOnImage(userImage, userRealMime);
        TryOnRequest request = new TryOnRequest(user, product, PROMPT);

        // 3) Gọi lần lượt các provider
        TryOnResult result = generateWithFallback(request, productId);

        // 4) Trả về đúng định dạng frontend đang dùng (imageBase64 + mimeType)
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("imageBase64", result.image().toBase64());
        out.put("mimeType", result.image().mimeType());
        out.put("tenSanPham", sp.getTenSanPham());
        out.put("productId", sp.getId());
        out.put("provider", result.provider());
        return out;
    }

    /**
     * Thử từng provider theo thứ tự. Quy tắc:
     * <ul>
     *   <li>Provider chưa có key -> bỏ qua (không tính là đã thử).</li>
     *   <li>Lỗi do ảnh người dùng (IMAGE_REJECTED...) -> dừng ngay, không tốn thêm tiền ở provider khác.</li>
     *   <li>Lỗi khác (hết credit, timeout, 5xx...) -> thử provider kế tiếp.</li>
     *   <li>Tất cả đều lỗi -> ném lỗi của provider ĐẦU TIÊN (provider chính), các lỗi còn lại đính kèm dạng suppressed.</li>
     * </ul>
     */
    private TryOnResult generateWithFallback(TryOnRequest request, Long productId) {
        List<TryOnException> failures = new ArrayList<>();

        for (TryOnProvider provider : providers) {
            if (!provider.isConfigured()) {
                log.debug("Bỏ qua provider {} vì chưa cấu hình key.", provider.name());
                continue;
            }
            long start = System.nanoTime();
            try {
                TryOnResult result = provider.generate(request);
                log.info("Thử giày OK: sản phẩm #{} bằng {} / {} ({} ms)", productId,
                        result.provider(), result.model(), (System.nanoTime() - start) / 1_000_000);
                return result;
            } catch (TryOnException e) {
                failures.add(e);
                log.warn("Provider {} lỗi {} ({} ms): {}", provider.name(), e.getCode(),
                        (System.nanoTime() - start) / 1_000_000, e.getMessage());
                if (!e.getCode().isFallbackAllowed()) {
                    throw e;
                }
            } catch (RuntimeException e) {
                // Lỗi bất ngờ trong provider (bug...): coi như lỗi upstream để vẫn fallback được
                TryOnException wrapped = new TryOnException(TryOnErrorCode.UPSTREAM_ERROR,
                        "Provider " + provider.name() + " ném lỗi không mong đợi: " + e, e);
                failures.add(wrapped);
                log.error("Provider {} lỗi không mong đợi", provider.name(), e);
            }
        }

        if (failures.isEmpty()) {
            throw new TryOnException(TryOnErrorCode.NOT_CONFIGURED,
                    "Chưa có provider nào được cấu hình. Đặt FAL_KEY (hoặc GEMINI_API_KEY) trong environment/.env rồi restart backend.");
        }
        TryOnException primary = failures.get(0);
        for (int i = 1; i < failures.size(); i++) primary.addSuppressed(failures.get(i));
        throw primary;
    }

    // ------------------------------------------------------------------
    // Tải ảnh sản phẩm
    // ------------------------------------------------------------------

    /**
     * Lấy ảnh sản phẩm từ trường {@code hinhAnh} trong DB. Hỗ trợ:
     * <ul>
     *   <li>{@code data:image/...;base64,...}</li>
     *   <li>{@code http(s)://...} (CDN, Supabase Storage, Cloudinary...)</li>
     *   <li>{@code /uploads/...}: đọc thẳng từ thư mục uploads trên ổ đĩa (nhanh hơn, không phụ thuộc mạng);
     *       nếu file không có thì thử tải qua {@code app.backend.url}.</li>
     * </ul>
     */
    private TryOnImage loadProductImage(String hinhAnh) {
        try {
            byte[] bytes;
            if (hinhAnh.startsWith("data:")) {
                int comma = hinhAnh.indexOf(',');
                if (comma < 0) throw new IOException("Data URI không hợp lệ");
                bytes = Base64.getDecoder().decode(hinhAnh.substring(comma + 1));
            } else if (hinhAnh.startsWith("http://") || hinhAnh.startsWith("https://")) {
                bytes = download(hinhAnh);
            } else {
                String rel = hinhAnh.startsWith("/") ? hinhAnh.substring(1) : hinhAnh;
                bytes = readFromUploads(rel);
                if (bytes == null) bytes = readFromFrontendPublic(rel);
                if (bytes == null) {
                    // /images/... là ảnh của frontend (Vite), còn lại là của backend
                    String base = rel.startsWith("images/") ? frontendBaseUrl : backendBaseUrl;
                    bytes = download(base + "/" + rel);
                }
            }

            if (bytes.length > MAX_PRODUCT_IMAGE_BYTES) {
                throw new IOException("Ảnh sản phẩm quá lớn (" + bytes.length + " bytes)");
            }
            String mime = TryOnImage.sniffMime(bytes);
            if (mime == null) {
                // Ảnh sản phẩm là GIF/SVG/AVIF... mà các model sinh ảnh không nhận
                throw new IOException("Ảnh sản phẩm không phải JPG/PNG/WEBP");
            }
            return new TryOnImage(bytes, mime);
        } catch (TryOnException e) {
            throw e;
        } catch (Exception e) {
            log.warn("Không tải được ảnh sản phẩm '{}': {}", shorten(hinhAnh), e.getMessage());
            throw new TryOnException(TryOnErrorCode.UPSTREAM_ERROR,
                    "Không tải được ảnh sản phẩm để thử giày. Vui lòng thử sản phẩm khác.",
                    "Lỗi tải ảnh sản phẩm: " + e.getMessage(), e);
        }
    }

    /**
     * Chọn ảnh sản phẩm để gửi cho AI. Thử lần lượt: ảnh trong DB -> ảnh frontend đang hiển thị (imageHint).
     * Cách này sửa lỗi "không tải được ảnh sản phẩm" với sản phẩm chưa có hinhAnh hoặc dùng ảnh /images/... của frontend.
     */
    private TryOnImage resolveProductImage(String dbImage, String imageHint) {
        List<String> candidates = new ArrayList<>();
        if (dbImage != null && !dbImage.isBlank()) candidates.add(dbImage.trim());
        String safeHint = sanitizeImageHint(imageHint);
        if (safeHint != null && !candidates.contains(safeHint)) candidates.add(safeHint);

        if (candidates.isEmpty()) {
            throw TryOnException.badInput("Sản phẩm này chưa có ảnh, không thể thử giày AI.");
        }
        TryOnException first = null;
        for (String c : candidates) {
            try {
                return loadProductImage(c);
            } catch (TryOnException e) {
                if (first == null) first = e;
                log.warn("Ảnh sản phẩm '{}' không dùng được, thử ảnh kế tiếp (nếu có).", shorten(c));
            }
        }
        throw first;
    }

    /**
     * Chỉ nhận đường dẫn tương đối /images/... hoặc /uploads/... (hoặc URL localhost trỏ tới các đường dẫn đó).
     * Không nhận URL tuỳ ý từ client để tránh SSRF.
     */
    private static String sanitizeImageHint(String hint) {
        if (hint == null) return null;
        String h = hint.trim();
        if (h.isEmpty() || h.length() > 300) return null;
        if (h.startsWith("http://") || h.startsWith("https://")) {
            try {
                URI u = URI.create(h);
                String host = u.getHost();
                if (host == null || !(host.equals("localhost") || host.equals("127.0.0.1"))) return null;
                h = u.getPath();
            } catch (IllegalArgumentException e) {
                return null;
            }
        }
        if (h == null || h.contains("..") || h.contains("\\")) return null;
        if (h.startsWith("/images/") || h.startsWith("/uploads/")) return h;
        return null;
    }

    /** Đọc ảnh /images/... trực tiếp từ frontend/public trên ổ đĩa; trả null nếu không có. */
    private byte[] readFromFrontendPublic(String relativePath) throws IOException {
        if (!relativePath.startsWith("images/")) return null;
        Path file = frontendPublicRoot.resolve(relativePath).normalize();
        if (!file.startsWith(frontendPublicRoot) || !Files.isRegularFile(file)) return null;
        return Files.readAllBytes(file);
    }

    /** Đọc file trong thư mục uploads; trả null nếu không phải đường dẫn uploads hoặc file không tồn tại. */
    private static byte[] readFromUploads(String relativePath) throws IOException {
        if (!relativePath.startsWith("uploads/")) return null;
        Path root = UploadController.UPLOAD_ROOT;
        Path file = root.resolve(relativePath.substring("uploads/".length())).normalize();
        // Chặn path traversal (../../etc/passwd): file phải nằm trong thư mục uploads
        if (!file.startsWith(root) || !Files.isRegularFile(file)) return null;
        return Files.readAllBytes(file);
    }

    private byte[] download(String url) throws IOException, InterruptedException {
        HttpRequest req = HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(30)).GET().build();
        HttpResponse<byte[]> res = httpClient.send(req, HttpResponse.BodyHandlers.ofByteArray());
        if (res.statusCode() >= 400) {
            throw new IOException("HTTP " + res.statusCode() + " khi tải " + url);
        }
        return res.body();
    }

    /** Rút gọn chuỗi dài (vd data URI) khi ghi log để không in cả ảnh base64 ra console. */
    private static String shorten(String s) {
        return s.length() <= 120 ? s : s.substring(0, 120) + "...";
    }
}
