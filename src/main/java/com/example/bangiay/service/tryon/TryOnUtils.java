package com.example.bangiay.service.tryon;

import java.util.Locale;

/** Hàm tiện ích nhỏ dùng chung cho các provider. */
final class TryOnUtils {

    private TryOnUtils() {}

    /** Cắt chuỗi để log gọn, tránh in cả response khổng lồ. */
    static String truncate(String s, int max) {
        if (s == null) return "";
        return s.length() <= max ? s : s.substring(0, max) + "...";
    }

    /** Kiểm tra chuỗi (không phân biệt hoa thường) có chứa một trong các từ khoá không. */
    static boolean containsAny(String text, String... keywords) {
        if (text == null) return false;
        String lower = text.toLowerCase(Locale.ROOT);
        for (String k : keywords) {
            if (lower.contains(k.toLowerCase(Locale.ROOT))) return true;
        }
        return false;
    }

    /** Tách danh sách cấu hình dạng "a, b, c" thành List, bỏ phần tử rỗng. */
    static java.util.List<String> splitCsv(String csv) {
        if (csv == null || csv.isBlank()) return java.util.List.of();
        return java.util.Arrays.stream(csv.split(","))
                .map(String::trim)
                .filter(s -> !s.isEmpty())
                .toList();
    }
}
