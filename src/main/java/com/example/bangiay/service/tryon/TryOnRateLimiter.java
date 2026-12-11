package com.example.bangiay.service.tryon;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.util.ArrayDeque;
import java.util.Deque;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Giới hạn số lần thử giày AI theo từng khách (mặc định theo IP) trong 1 giờ.
 *
 * <p>Vì sao cần: mỗi lần gọi AI tốn tiền thật (~vài trăm đồng), mà endpoint /api/ai/try-on đang mở công khai.
 * Không giới hạn thì chỉ cần một vòng lặp là hết sạch credit. Đây là bản đơn giản, lưu trong RAM
 * (restart server sẽ reset, chạy nhiều instance thì mỗi instance đếm riêng). Đủ dùng cho đồ án / shop nhỏ.
 *
 * <p>Đặt {@code tryon.rate-limit.max-per-hour=0} để tắt.
 */
@Component
public class TryOnRateLimiter {

    private static final long WINDOW_MS = 60L * 60 * 1000;
    private static final int CLEANUP_THRESHOLD = 5000;

    private final int maxPerHour;
    private final Map<String, Deque<Long>> hits = new ConcurrentHashMap<>();

    public TryOnRateLimiter(@Value("${tryon.rate-limit.max-per-hour:10}") int maxPerHour) {
        this.maxPerHour = maxPerHour;
    }

    /**
     * Ghi nhận một lượt thử; ném {@link TryOnException} (USER_LIMIT) nếu vượt hạn mức.
     *
     * @param key định danh khách (thường là IP)
     */
    public void check(String key) {
        if (maxPerHour <= 0) return;
        long now = System.currentTimeMillis();
        if (hits.size() > CLEANUP_THRESHOLD) cleanup(now);

        Deque<Long> queue = hits.computeIfAbsent(key == null ? "unknown" : key, k -> new ArrayDeque<>());
        synchronized (queue) {
            while (!queue.isEmpty() && now - queue.peekFirst() > WINDOW_MS) queue.pollFirst();
            if (queue.size() >= maxPerHour) {
                long waitMin = Math.max(1, (WINDOW_MS - (now - queue.peekFirst())) / 60_000);
                throw new TryOnException(TryOnErrorCode.USER_LIMIT,
                        "Bạn đã thử giày " + maxPerHour + " lần trong 1 giờ. Vui lòng thử lại sau khoảng " + waitMin + " phút.",
                        "Vượt hạn mức " + maxPerHour + " lượt/giờ cho " + key, null);
            }
            queue.addLast(now);
        }
    }

    /** Dọn các khách đã quá 1 giờ không thử để map không phình mãi. */
    private void cleanup(long now) {
        hits.entrySet().removeIf(e -> {
            Deque<Long> q = e.getValue();
            synchronized (q) {
                return q.isEmpty() || now - q.peekLast() > WINDOW_MS;
            }
        });
    }
}
