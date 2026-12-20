package com.example.bangiay.dto;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;

public class ChatDtos {

    public record GuiTinRequest(String noiDung, Long nhanVienId) {}

    /** sanPhams: thẻ sản phẩm bot gợi ý kèm tin nhắn (rỗng với tin của khách / nhân viên). */
    public record TinNhanDto(Long id, String nguoiGui, String noiDung, LocalDateTime ngayGui,
                             List<SanPhamGoiYDto> sanPhams) {
        public TinNhanDto(Long id, String nguoiGui, String noiDung, LocalDateTime ngayGui) {
            this(id, nguoiGui, noiDung, ngayGui, List.of());
        }
    }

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

    /** Một lượt trong hội thoại (nguoiGui: KHACH | BOT). */
    public record LuotChat(String nguoiGui, String noiDung) {}

    /**
     * lichSu: (cũ) chỉ các tin của khách. hoiThoai: (mới) cả hai phía, theo thứ tự thời gian —
     * nếu có thì ưu tiên dùng để AI hiểu đúng câu hỏi nối tiếp.
     */
    public record BotHoiRequest(String noiDung, List<String> lichSu, List<LuotChat> hoiThoai) {}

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