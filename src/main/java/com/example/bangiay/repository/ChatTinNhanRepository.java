package com.example.bangiay.repository;

import com.example.bangiay.entity.ChatTinNhan;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;

public interface ChatTinNhanRepository extends JpaRepository<ChatTinNhan, Long> {

    List<ChatTinNhan> findByHoiThoaiIdOrderByIdAsc(Long hoiThoaiId);

    /** 8 tin gần nhất của hội thoại (mới → cũ) làm ngữ cảnh cho bot. */
    List<ChatTinNhan> findTop8ByHoiThoaiIdOrderByIdDesc(Long hoiThoaiId);

    /** Tổng tin khách chưa được nhân viên đọc — 1 truy vấn thay vì 1 truy vấn / hội thoại. */
    @Query("select count(t) from ChatTinNhan t where t.nguoiGui = 'KHACH' and t.daDocBoiNv = false")
    long demTinKhachChuaDoc();

    /** [hoiThoaiId, số tin chưa đọc] cho mọi hội thoại trong 1 truy vấn. */
    @Query("select t.hoiThoaiId, count(t) from ChatTinNhan t " +
            "where t.nguoiGui = 'KHACH' and t.daDocBoiNv = false group by t.hoiThoaiId")
    List<Object[]> demChuaDocTheoHoiThoai();

    long countByHoiThoaiIdAndNguoiGuiAndDaDocBoiNvFalse(Long hoiThoaiId, String nguoiGui);

    long countByHoiThoaiIdAndNguoiGuiInAndDaDocBoiKhFalse(Long hoiThoaiId, List<String> nguoiGui);

    @Modifying
    @Query("update ChatTinNhan t set t.daDocBoiNv = true " +
            "where t.hoiThoaiId = :id and t.nguoiGui = 'KHACH' and t.daDocBoiNv = false")
    int danhDauNhanVienDaDoc(@Param("id") Long hoiThoaiId);

    @Modifying
    @Query("update ChatTinNhan t set t.daDocBoiKh = true " +
            "where t.hoiThoaiId = :id and t.nguoiGui <> 'KHACH' and t.daDocBoiKh = false")
    int danhDauKhachDaDoc(@Param("id") Long hoiThoaiId);
}
