package com.example.bangiay.service.tryon;

/**
 * Dữ liệu đầu vào chuẩn hoá để gửi cho mọi provider.
 *
 * @param userImage    ảnh khách hàng (Ảnh 1)
 * @param productImage ảnh đôi giày (Ảnh 2)
 * @param prompt       câu lệnh mô tả việc cần làm
 */
public record TryOnRequest(TryOnImage userImage, TryOnImage productImage, String prompt) {
}
