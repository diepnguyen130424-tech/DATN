package com.example.bangiay.service;

import com.example.bangiay.entity.SanPham;
import com.example.bangiay.repository.SanPhamRepository;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientResponseException;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.*;
import java.util.logging.Logger;

@Service
public class AiTryOnService {

    private static final Logger LOGGER = Logger.getLogger(AiTryOnService.class.getName());
    private static final ObjectMapper MAPPER = new ObjectMapper();

    /** Model hỗ trợ sinh ảnh (điều chỉnh theo key/model bạn đang dùng). */
    private static final List<String> GEMINI_MODELS = List.of(
            "gemini-3.1-flash-image",
            "gemini-2.5-flash-image"
    );

    private static final String GEMINI_BASE =
            "https://generativelanguage.googleapis.com/v1beta/models/";

    private final SanPhamRepository sanPhamRepository;
    private final RestClient restClient = RestClient.builder().build();
    private final HttpClient httpClient = HttpClient.newHttpClient();

    @Value("${GEMINI_API_KEY:}")
    private String apiKey;

    public AiTryOnService(SanPhamRepository sanPhamRepository) {
        this.sanPhamRepository = sanPhamRepository;
    }

    /**
     * Tạo ảnh thử giày: user photo + ảnh sản phẩm → ảnh người mặc giày đó.
     *
     * @param userImage bytes ảnh người dùng
     * @param userMime  image/jpeg | image/png | image/webp
     * @param productId id sản phẩm
     * @return map: { "imageBase64": "...", "mimeType": "image/png", "tenSanPham": "..." }
     */
    public Map<String, Object> tryOn(byte[] userImage, String userMime, Long productId) throws Exception {
        if (apiKey == null || apiKey.isBlank()) {
            throw new IllegalStateException(
                    "Chưa cấu hình GEMINI_API_KEY. Thêm vào environment rồi restart backend.");
        }
        if (userImage == null || userImage.length == 0) {
            throw new IllegalArgumentException("Ảnh của bạn đang trống.");
        }
        if (userMime == null || !userMime.startsWith("image/")) {
            throw new IllegalArgumentException("File tải lên không phải ảnh hợp lệ.");
        }
        if (productId == null) {
            throw new IllegalArgumentException("Thiếu mã sản phẩm.");
        }

        SanPham sp = sanPhamRepository.findById(productId)
                .orElseThrow(() -> new IllegalArgumentException("Không tìm thấy sản phẩm #" + productId));

        String hinhAnh = sp.getHinhAnh();
        if (hinhAnh == null || hinhAnh.isBlank()) {
            throw new IllegalStateException("Sản phẩm này chưa có ảnh, không thể thử giày AI.");
        }

        // Tải ảnh sản phẩm (URL tuyệt đối hoặc relative)
        byte[] productBytes;
        String productMime;
        try {
            var fetched = downloadImage(hinhAnh);
            productBytes = fetched.bytes();
            productMime = fetched.mime();
        } catch (Exception e) {
            LOGGER.warning("Không tải được ảnh sản phẩm: " + e.getMessage());
            throw new IllegalStateException("Không tải được ảnh sản phẩm để tạo thử giày.");
        }

        String prompt = """
                Bạn là AI chuyên tạo ảnh thử đồ (virtual try-on) cho giày.

                INPUT:
                - Ảnh 1: ảnh người dùng (có thể là toàn thân hoặc nửa dưới, cần nhìn thấy bàn chân / vùng chân).
                - Ảnh 2: ảnh đôi giày sản phẩm cần thử.

                NHIỆM VỤ:
                Tạo MỘT ảnh mới trong đó người trong Ảnh 1 đang MẶC đúng đôi giày ở Ảnh 2.
                - Giữ nguyên khuôn mặt, dáng người, tư thế, nền, ánh sáng của Ảnh 1 càng nhiều càng tốt.
                - Thay / vẽ lại phần giày sao cho khớp chân, đúng mẫu, màu sắc, form dáng của giày ở Ảnh 2.
                - Giày phải nhìn tự nhiên, tỷ lệ chân hợp lý, không méo mó.
                - Nếu ảnh người dùng không nhìn rõ chân, vẫn cố gắng đặt giày ở vị trí chân một cách hợp lý nhất.

                CHỈ trả về ảnh kết quả (image), không trả thêm chữ giải thích.
                """;

        String userB64 = Base64.getEncoder().encodeToString(userImage);
        String productB64 = Base64.getEncoder().encodeToString(productBytes);

        Exception last = null;
        for (String model : GEMINI_MODELS) {
            try {
                Map<String, Object> result = callGeminiImage(model, prompt, userB64, userMime, productB64, productMime);
                result.put("tenSanPham", sp.getTenSanPham());
                result.put("productId", sp.getId());
                return result;
            } catch (Exception e) {
                last = e;
                LOGGER.warning("Model " + model + " fail: " + e.getMessage());
            }
        }
        throw last != null ? last : new IllegalStateException("Không tạo được ảnh thử giày.");
    }

    private Map<String, Object> callGeminiImage(
            String model,
            String prompt,
            String userB64, String userMime,
            String productB64, String productMime
    ) throws Exception {

        // Cấu trúc request multimodal + yêu cầu trả ảnh
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("contents", List.of(Map.of(
                "role", "user",
                "parts", List.of(
                        Map.of("text", prompt),
                        Map.of("inline_data", Map.of(
                                "mime_type", userMime,
                                "data", userB64
                        )),
                        Map.of("inline_data", Map.of(
                                "mime_type", productMime,
                                "data", productB64
                        ))
                )
        )));

        // Một số model image-generation cần generationConfig.responseModalities
        body.put("generationConfig", Map.of(
                "responseModalities", List.of("TEXT", "IMAGE"),
                "temperature", 0.4
        ));

        String url = GEMINI_BASE + model + ":generateContent";

        String json;
        try {
            json = restClient.post()
                    .uri(url)
                    .header("x-goog-api-key", apiKey.trim())
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(MAPPER.writeValueAsString(body))
                    .retrieve()
                    .body(String.class);
        } catch (RestClientResponseException ex) {
            if (ex.getStatusCode().value() == 429) {
                throw new IllegalStateException(
                        "Gemini từ chối vì hết hạn mức: các model tạo ảnh (gemini-*-image) không có gói miễn phí "
                        + "(limit: 0). Hãy bật thanh toán cho project Google AI Studio của key này, "
                        + "hoặc dùng key khác đã bật thanh toán rồi thử lại.");
            }
            throw new IllegalStateException(
                    "Gemini lỗi " + ex.getStatusCode().value() + ": " + truncate(ex.getResponseBodyAsString(), 400));
        }

        JsonNode root = MAPPER.readTree(json);
        JsonNode parts = root.path("candidates").path(0).path("content").path("parts");
        if (!parts.isArray()) {
            throw new IllegalStateException("Gemini không trả về ảnh. Response: " + truncate(json, 300));
        }

        for (JsonNode part : parts) {
            // Một số bản dùng inlineData, một số inline_data
            JsonNode inline = part.has("inlineData") ? part.get("inlineData") : part.get("inline_data");
            if (inline != null && inline.has("data")) {
                String b64 = inline.get("data").asText();
                String mime = inline.has("mimeType")
                        ? inline.get("mimeType").asText()
                        : inline.path("mime_type").asText("image/png");
                Map<String, Object> out = new LinkedHashMap<>();
                out.put("imageBase64", b64);
                out.put("mimeType", mime);
                return out;
            }
        }

        // Fallback: model chỉ trả text → báo lỗi rõ
        String text = parts.path(0).path("text").asText("");
        throw new IllegalStateException(
                "Model không sinh được ảnh. " + (text.isBlank() ? "Thử model khác hoặc kiểm tra quyền API." : text));
    }

    private record FetchedImage(byte[] bytes, String mime) {}

    private FetchedImage downloadImage(String urlOrPath) throws Exception {
        String url = urlOrPath.trim();
        if (!url.startsWith("http://") && !url.startsWith("https://")) {
            // Ảnh local của shop – chỉnh base URL cho đúng server của bạn
            if (url.startsWith("/")) {
                url = "http://localhost:8080" + url;
            } else {
                url = "http://localhost:8080/" + url;
            }
        }

        HttpRequest req = HttpRequest.newBuilder(URI.create(url)).GET().build();
        HttpResponse<byte[]> res = httpClient.send(req, HttpResponse.BodyHandlers.ofByteArray());
        if (res.statusCode() >= 400) {
            throw new IllegalStateException("HTTP " + res.statusCode() + " khi tải ảnh sản phẩm");
        }
        String mime = res.headers().firstValue("Content-Type").orElse("image/jpeg");
        if (mime.contains(";")) mime = mime.substring(0, mime.indexOf(';')).trim();
        if (!mime.startsWith("image/")) mime = "image/jpeg";
        return new FetchedImage(res.body(), mime);
    }

    private static String truncate(String s, int max) {
        if (s == null) return "";
        return s.length() <= max ? s : s.substring(0, max) + "...";
    }
}