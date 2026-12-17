package com.example.bangiay.config;

import com.example.bangiay.service.RealtimeEventService;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Set;

/**
 * Sau mỗi thao tác GHI (POST/PUT/PATCH/DELETE) thành công vào /api/**, tự phát sự kiện realtime
 * cho các chủ đề bị ảnh hưởng. Chạy sau khi controller/service đã commit nên client tải lại là thấy dữ liệu mới.
 * Không cần sửa từng controller.
 */
@Component
@RequiredArgsConstructor
public class RealtimeBroadcastFilter extends OncePerRequestFilter {

    private static final Set<String> BO_QUA = Set.of(
            "realtime", "auth", "ai", "ai-size", "ship", "upload",
            "gio-hang", "yeu-thich", "dia-chi", "chat");

    /** Chủ đề chính -> các chủ đề liên quan cũng cần làm mới. */
    private static final Map<String, Set<String>> LIEN_QUAN = Map.ofEntries(
            Map.entry("hoa-don", Set.of("san-pham", "kho", "dashboard", "thong-bao", "khach-hang", "ma-giam-gia", "doi-tra")),
            Map.entry("sepay", Set.of("hoa-don", "dashboard", "thong-bao", "san-pham", "kho")),
            Map.entry("san-pham", Set.of("kho", "dashboard")),
            Map.entry("san-pham-chi-tiet", Set.of("san-pham", "kho", "dashboard")),
            Map.entry("kho", Set.of("san-pham", "dashboard")),
            Map.entry("khach-hang", Set.of("dashboard")),
            Map.entry("hang-khach-hang", Set.of("khach-hang")),
            Map.entry("danh-muc", Set.of("san-pham")),
            Map.entry("thuong-hieu", Set.of("san-pham")),
            Map.entry("kich-co", Set.of("san-pham")),
            Map.entry("mau-sac", Set.of("san-pham")),
            Map.entry("chuong-trinh-giam-gia", Set.of("san-pham")),
            Map.entry("danh-gia", Set.of("san-pham")),
            Map.entry("doi-tra", Set.of("hoa-don", "kho", "san-pham", "dashboard", "thong-bao"))
    );

    private final RealtimeEventService realtime;

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String m = request.getMethod();
        boolean ghi = "POST".equals(m) || "PUT".equals(m) || "PATCH".equals(m) || "DELETE".equals(m);
        return !ghi || !request.getRequestURI().startsWith("/api/");
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        chain.doFilter(request, response);

        int status = response.getStatus();
        if (status < 200 || status >= 300) return;

        String[] parts = request.getRequestURI().substring("/api/".length()).split("/");
        String chinh = parts.length > 0 ? parts[0] : "";
        if (chinh.isEmpty() || BO_QUA.contains(chinh)) return;

        // Giữ/nhả hàng ở POS bấm liên tục, không phát để khỏi dội DB (tồn kho đúng khi chốt đơn).
        String uri = request.getRequestURI();
        if (uri.endsWith("/giu-hang") || uri.endsWith("/nha-hang")) return;

        Set<String> topics = new LinkedHashSet<>();
        topics.add(chinh);
        topics.addAll(LIEN_QUAN.getOrDefault(chinh, Set.of()));
        realtime.phat(topics, request.getHeader("X-Client-Id"));
    }
}
