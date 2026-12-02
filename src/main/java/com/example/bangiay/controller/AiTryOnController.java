package com.example.bangiay.controller;

import com.example.bangiay.service.AiTryOnService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.util.Map;

@RestController
@RequestMapping("/api/ai")
@RequiredArgsConstructor
@CrossOrigin(origins = {"http://localhost:5173", "http://localhost:5174"})
public class AiTryOnController {

    private final AiTryOnService aiTryOnService;

    /**
     * POST /api/ai/try-on
     * form-data:
     *   - file: ảnh người dùng
     *   - productId: id sản phẩm giày
     */
    @PostMapping(value = "/try-on", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<?> tryOn(
            @RequestPart("file") MultipartFile file,
            @RequestParam("productId") Long productId
    ) {
        try {
            if (file == null || file.isEmpty()) {
                return ResponseEntity.badRequest().body(Map.of("message", "Vui lòng chọn ảnh của bạn."));
            }
            if (file.getSize() > 8 * 1024 * 1024) {
                return ResponseEntity.badRequest().body(Map.of("message", "Ảnh tối đa 8MB."));
            }
            String mime = file.getContentType();
            if (mime == null || !mime.matches("image/(jpeg|png|webp|jpg)")) {
                return ResponseEntity.badRequest().body(Map.of("message", "Chỉ hỗ trợ JPG, PNG, WEBP."));
            }

            Map<String, Object> result = aiTryOnService.tryOn(file.getBytes(), mime, productId);
            return ResponseEntity.ok(result);
        } catch (IllegalArgumentException | IllegalStateException e) {
            return ResponseEntity.badRequest().body(Map.of("message", e.getMessage()));
        } catch (Exception e) {
            e.printStackTrace();
            return ResponseEntity.internalServerError()
                    .body(Map.of("message", "Không tạo được ảnh thử giày: " + e.getMessage()));
        }
    }
}