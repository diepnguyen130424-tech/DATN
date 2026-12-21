package com.example.bangiay.service;

import com.example.bangiay.service.ChatBotEngine.DonHangIdx;
import com.example.bangiay.service.ChatBotEngine.LichSu;
import com.example.bangiay.service.ChatBotEngine.SanPhamIdx;

import java.math.BigDecimal;
import java.text.Normalizer;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.stream.Collectors;

/**
 * Tạo ngữ cảnh gọn, có liên quan cho ChatBot AI.
 * Class này chỉ xử lý dữ liệu đã được ChatBotService lấy từ hệ thống,
 * không truy cập database hay gọi API bên ngoài.
 */
public final class ChatContextBuilder {
    private static final DateTimeFormatter DATE = DateTimeFormatter.ofPattern("dd/MM/yyyy");

    private ChatContextBuilder() {}

    public record Voucher(String ma, String ten, String loai, BigDecimal giaTri,
                          BigDecimal giamToiDa, BigDecimal donToiThieu,
                          LocalDateTime ngayKetThuc, String hangToiThieu, int conLai) {}

    public record ChuongTrinh(String ten, String loai, BigDecimal giaTri, String phamVi,
                              String thuongHieu, LocalDateTime ngayKetThuc) {}

    public static List<SanPhamIdx> chonSanPham(String noiDung, List<LichSu> lichSu,
                                               List<SanPhamIdx> sanPhamRule,
                                               List<SanPhamIdx> tatCa, int gioiHan) {
        int limit = Math.max(1, Math.min(30, gioiHan));
        LinkedHashMap<Long, SanPhamIdx> ketQua = new LinkedHashMap<>();

        // Ưu tiên những sản phẩm mà rule-based engine đã xác định được.
        if (sanPhamRule != null) {
            for (SanPhamIdx sp : sanPhamRule) {
                if (sp != null) ketQua.putIfAbsent(sp.id, sp);
                if (ketQua.size() >= limit) return List.copyOf(ketQua.values());
            }
        }

        String query = norm(noiDung);
        String history = "";
        if (lichSu != null && !lichSu.isEmpty()) {
            int from = Math.max(0, lichSu.size() - 4);
            history = lichSu.subList(from, lichSu.size()).stream()
                    .filter(Objects::nonNull)
                    .map(LichSu::noiDung)
                    .filter(Objects::nonNull)
                    .collect(Collectors.joining(" "));
        }
        String all = (query + " " + norm(history)).trim();
        if (tatCa == null || tatCa.isEmpty() || all.isBlank()) {
            return List.copyOf(ketQua.values());
        }

        Set<String> tokens = Arrays.stream(all.split("\\s+"))
                .filter(t -> t.length() >= 2)
                .collect(Collectors.toSet());
        List<Scored> ranked = new ArrayList<>();
        for (SanPhamIdx sp : tatCa) {
            if (sp == null || ketQua.containsKey(sp.id)) continue;
            String name = norm(sp.ten);
            String brand = norm(sp.hang);
            String category = norm(sp.danhMuc);
            int score = 0;
            if (!query.isBlank() && name.contains(query)) score += 100;
            if (!query.isBlank() && brand.contains(query)) score += 55;
            if (!query.isBlank() && category.contains(query)) score += 35;
            for (String token : tokens) {
                if (name.contains(token)) score += 8;
                if (brand.contains(token)) score += 5;
                if (category.contains(token)) score += 3;
            }
            // Ưu tiên sản phẩm còn hàng khi mức độ liên quan tương đương.
            if (sp.tonTong > 0) score += 1;
            if (score > 0) ranked.add(new Scored(sp, score));
        }
        ranked.sort(Comparator.comparingInt(Scored::score).reversed());
        for (Scored item : ranked) {
            ketQua.putIfAbsent(item.product().id, item.product());
            if (ketQua.size() >= limit) break;
        }
        return List.copyOf(ketQua.values());
    }

    private record Scored(SanPhamIdx product, int score) {}

    public static boolean goiYHuuIch(String text) {
        if (text == null || text.isBlank()) return false;
        String s = norm(text);
        return s.contains("goi y") || s.contains("san pham") || s.contains("tim thay")
                || s.contains("size") || s.contains("con hang") || s.contains("khuyen mai")
                || s.contains("don hang");
    }

    public static String nguCanh(boolean laKhachDangNhap, List<DonHangIdx> donHang,
                                 List<SanPhamIdx> sanPham, String goiY) {
        StringBuilder out = new StringBuilder();
        if (laKhachDangNhap) out.append("Khách đang đăng nhập.\n");
        if (donHang != null && !donHang.isEmpty()) {
            out.append("ĐƠN HÀNG GẦN ĐÂY CỦA KHÁCH:\n");
            for (DonHangIdx d : donHang) {
                if (d == null) continue;
                out.append("- Mã: ").append(safe(d.ma))
                        .append("; trạng thái: ").append(safe(d.trangThai))
                        .append("; tổng thanh toán: ").append(money(d.tong))
                        .append("; ngày lập: ").append(date(d.ngayLap)).append('\n');
            }
        }
        if (sanPham != null && !sanPham.isEmpty()) {
            out.append("SẢN PHẨM LIÊN QUAN (dữ liệu hiện tại của cửa hàng):\n");
            for (SanPhamIdx sp : sanPham) {
                if (sp == null) continue;
                out.append("- id=").append(sp.id)
                        .append("; ").append(safe(sp.ten))
                        .append("; mã=").append(safe(sp.ma))
                        .append("; thương hiệu=").append(safe(sp.hang))
                        .append("; danh mục=").append(safe(sp.danhMuc))
                        .append("; giá=").append(money(sp.giaMin));
                if (sp.giaMax != null && !Objects.equals(sp.giaMin, sp.giaMax)) {
                    out.append(" - ").append(money(sp.giaMax));
                }
                out.append("; tổng tồn=").append(sp.tonTong).append("; biến thể=");
                if (sp.bienThe == null || sp.bienThe.isEmpty()) {
                    out.append("chưa có");
                } else {
                    out.append(sp.bienThe.stream().limit(20)
                            .map(v -> "size " + safe(v.size) + ", màu " + safe(v.mau)
                                    + ", tồn " + v.ton + ", giá " + money(v.gia))
                            .collect(Collectors.joining(" | ")));
                }
                out.append('\n');
            }
        }
        if (goiY != null && !goiY.isBlank()) {
            out.append("KẾT QUẢ TRA CỨU NHANH TỪ HỆ THỐNG:\n")
                    .append(goiY.trim()).append('\n');
        }
        return out.toString().trim();
    }

    public static String kienThuc(String khuyenMai) {
        StringBuilder out = new StringBuilder();
        out.append("Thông tin tư vấn: hỗ trợ tìm giày, kiểm tra giá/size/màu/tồn kho, ")
                .append("tra cứu đơn hàng và hướng dẫn chọn size theo chiều dài bàn chân.\n")
                .append("Chỉ xác nhận thông tin sản phẩm khi dữ liệu sản phẩm liên quan có cung cấp.\n");
        if (khuyenMai != null && !khuyenMai.isBlank()) {
            out.append("KHUYẾN MÃI ĐANG CÓ:\n").append(khuyenMai.trim());
        }
        return out.toString();
    }

    public static String moTaKhuyenMai(List<Voucher> vouchers, List<ChuongTrinh> programs) {
        StringBuilder out = new StringBuilder();
        if (vouchers != null && !vouchers.isEmpty()) {
            out.append("Mã giảm giá đang hoạt động:\n");
            for (Voucher v : vouchers) {
                if (v == null) continue;
                out.append("- ").append(safe(v.ma)).append(" (").append(safe(v.ten)).append("): ")
                        .append(discount(v.loai, v.giaTri)).append("; còn ")
                        .append(v.conLai).append(" lượt");
                if (v.donToiThieu != null) out.append("; đơn tối thiểu ").append(money(v.donToiThieu));
                if (v.giamToiDa != null) out.append("; giảm tối đa ").append(money(v.giamToiDa));
                if (v.hangToiThieu != null && !v.hangToiThieu.isBlank())
                    out.append("; hạng tối thiểu ").append(v.hangToiThieu);
                if (v.ngayKetThuc != null) out.append("; hết hạn ").append(date(v.ngayKetThuc));
                out.append('\n');
            }
        }
        if (programs != null && !programs.isEmpty()) {
            out.append("Chương trình giảm giá đang hoạt động:\n");
            for (ChuongTrinh c : programs) {
                if (c == null) continue;
                out.append("- ").append(safe(c.ten)).append(": ")
                        .append(discount(c.loai, c.giaTri))
                        .append("; phạm vi ").append(safe(c.phamVi));
                if (c.thuongHieu != null && !c.thuongHieu.isBlank())
                    out.append("; thương hiệu ").append(c.thuongHieu);
                if (c.ngayKetThuc != null) out.append("; hết hạn ").append(date(c.ngayKetThuc));
                out.append('\n');
            }
        }
        return out.toString().trim();
    }

    private static String discount(String type, BigDecimal value) {
        if (value == null) return "mức giảm theo chương trình";
        String t = norm(type);
        if (t.contains("phan tram") || t.contains("percent") || t.contains("%"))
            return value.stripTrailingZeros().toPlainString() + "%";
        return money(value);
    }

    private static String money(BigDecimal value) {
        return value == null ? "chưa có dữ liệu" : String.format("%,d₫", value.longValue()).replace(',', '.');
    }

    private static String date(LocalDateTime value) {
        return value == null ? "không rõ" : value.format(DATE);
    }

    private static String safe(String value) {
        return value == null || value.isBlank() ? "không có" : value.trim();
    }

    private static String norm(String value) {
        if (value == null) return "";
        String s = Normalizer.normalize(value, Normalizer.Form.NFD)
                .replaceAll("\\p{M}+", "")
                .replace('đ', 'd').replace('Đ', 'D')
                .toLowerCase(Locale.ROOT);
        return s.replaceAll("[^a-z0-9]+", " ").trim();
    }
}
