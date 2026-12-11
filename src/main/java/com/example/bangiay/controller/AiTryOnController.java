package com.example.bangiay.controller;

import com.example.bangiay.service.AiTryOnService;
import com.example.bangiay.service.tryon.TryOnErrorCode;
import com.example.bangiay.service.tryon.TryOnException;
import com.example.bangiay.service.tryon.TryOnRateLimiter;
import jakarta.servlet.http.HttpServletRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.CrossOrigin;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * API thử giày bằng AI.
 *
 * <p>Hợp đồng với frontend (không đổi so với bản cũ):
 * <ul>
 *   <li>Request: multipart/form-data gồm {@code file} (ảnh người dùng) và {@code productId}.</li>
 *   <li>Thành công (200): {@code { imageBase64, mimeType, tenSanPham, productId, provider }}.</li>
 *   <li>Thất bại: HTTP 4xx/5xx kèm {@code { message, code }}; {@code message} là câu tiếng Việt thân thiện,
 *       React chỉ cần hiển thị {@code data.message} như hiện tại.</li>
 * </ul>
 */
@RestController
@RequestMapping("/api/ai")
@CrossOrigin(origins = {"http://localhost:5173", "http://localhost:5174"})
public class AiTryOnController {

    private static final Logger log = LoggerFactory.getLogger(AiTryOnController.class);

    /** Phải khớp spring.servlet.multipart.max-file-size (hiện là 5MB), nếu không Spring sẽ chặn trước controller. */
    private static final long MAX_FILE_BYTES = 5L * 1024 * 1024;

    private final AiTryOnService aiTryOnService;
    private final TryOnRateLimiter rateLimiter;

    /** true: trả thêm trường {@code detail} (lỗi kỹ thuật) để debug. Luôn để false khi chạy thật. */
    private final boolean debug;

    public AiTryOnController(AiTryOnService aiTryOnService,
                             TryOnRateLimiter rateLimiter,
                             @Value("${tryon.debug:false}") boolean debug) {
        this.aiTryOnService = aiTryOnService;
        this.rateLimiter = rateLimiter;
        this.debug = debug;
    }

    /**
     * POST /api/ai/try-on
     * form-data:
     *   - file: ảnh người dùng (JPG/PNG/WEBP, tối đa 5MB)
     *   - productId: id sản phẩm giày
     */
    @PostMapping(value = "/try-on", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<Map<String, Object>> tryOn(
            @RequestPart("file") MultipartFile file,
            @RequestParam("productId") Long productId,
            @RequestParam(value = "imageUrl", required = false) String imageUrl,
            HttpServletRequest request
    ) {
        try {
            // Chống spam: mỗi lần gọi AI đều tốn tiền thật
            rateLimiter.check(request.getRemoteAddr());

            if (file == null || file.isEmpty()) {
                throw TryOnException.badInput("Vui lòng chọn ảnh của bạn.");
            }
            if (file.getSize() > MAX_FILE_BYTES) {
                throw TryOnException.badInput("Ảnh tối đa 5MB.");
            }

            Map<String, Object> result = aiTryOnService.tryOn(file.getBytes(), file.getContentType(), productId, imageUrl);
            return ResponseEntity.ok(result);

        } catch (TryOnException e) {
            return error(e);
        } catch (IOException e) {
            log.warn("Không đọc được file upload: {}", e.getMessage());
            return error(new TryOnException(TryOnErrorCode.INVALID_INPUT,
                    "Không đọc được ảnh tải lên. Vui lòng thử lại.", e.getMessage(), e));
        } catch (Exception e) {
            // Lỗi không lường trước: ghi log đầy đủ, nhưng không lộ chi tiết cho khách
            log.error("Lỗi không mong đợi khi thử giày AI", e);
            return error(new TryOnException(TryOnErrorCode.UPSTREAM_ERROR,
                    "Không tạo được ảnh thử giày. Vui lòng thử lại sau.", String.valueOf(e), e));
        }
    }

    /** Đổi TryOnException thành response JSON { message, code } với HTTP status tương ứng. */
    private ResponseEntity<Map<String, Object>> error(TryOnException e) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("message", e.getUserMessage());
        body.put("code", e.getCode().name());
        if (debug) body.put("detail", e.getMessage());
        return ResponseEntity.status(e.getCode().httpStatus()).body(body);
    }
}
