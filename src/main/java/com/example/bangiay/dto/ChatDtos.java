package com.example.bangiay.dto;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;

public class ChatDtos {

    public record GuiTinRequest(String noiDung, Long nhanVienId) {}

    public record TinNhanDto(Long id, String nguoiGui, String noiDung, LocalDateTime ngayGui) {}

    /** Dùng cho khách: toàn bộ hội thoại + chế độ hiện tại */
    public record HoiThoaiKhachDto(Long id, String cheDo, List<TinNhanDto> tinNhan, long chuaDoc) {}

    /** Dùng cho nhân viên: danh sách hội thoại */
    public record HoiThoaiNhanVienDto(
            Long id,
            Long khachHangId,
            String tenKhachHang,
            String soDienThoai,
            String cheDo,
            String tinCuoi,
            LocalDateTime ngayCapNhat,
            long chuaDoc
    ) {}

    public record ChiTietHoiThoaiDto(HoiThoaiNhanVienDto hoiThoai, List<TinNhanDto> tinNhan) {}

    public record BotHoiRequest(String noiDung, List<String> lichSu) {}

    /** Sản phẩm gợi ý kèm theo câu trả lời bot (để frontend hiện card). */
    public record SanPhamGoiYDto(
            Long id,
            String ten,
            String ma,
            BigDecimal giaMin,
            BigDecimal giaMax,
            String hinhAnh,
            List<String> sizes,
            int ton
    ) {}

    public record BotHoiResponse(String traLoi, List<SanPhamGoiYDto> sanPhams) {
        public BotHoiResponse(String traLoi) {
            this(traLoi, List.of());
        }
    }

    public record ChuaDocResponse(long chuaDoc) {}
}