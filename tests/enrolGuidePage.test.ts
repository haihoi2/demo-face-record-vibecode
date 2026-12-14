/**
 * The operator guide for enrolling a face (public/huong-dan/dang-ky-khuon-mat.html):
 * it ships with the build, works on a LAN-only site, carries no credentials,
 * names the real controls, and the registration page links to it.
 */
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { ENROL_GUIDE_PATH } from "../src/utils/gates";
import { ENROL_TARGET } from "../src/server/enrolDiversity";

const page = readFileSync(`public${ENROL_GUIDE_PATH}`, "utf8");
const regPage = readFileSync("src/components/EmployeeRegistration.tsx", "utf8");
const navbar = readFileSync("src/components/Navbar.tsx", "utf8");

describe("operator guide page: enrolling a face", () => {
  it("is a standalone HTML page served from public/", () => {
    assert.match(ENROL_GUIDE_PATH, /^\/huong-dan\/[a-z-]+\.html$/);
    assert.match(page, /^<!DOCTYPE html>/);
    assert.match(page, /<html lang="vi">/);
    assert.match(page, /<title>[^<]+<\/title>/);
  });

  it("loads nothing from outside the gateway (LAN-only sites)", () => {
    assert.doesNotMatch(page, /https?:\/\//i);
    assert.doesNotMatch(page, /<script\b/i);
  });

  it("carries no camera URL, credential, token or score threshold", () => {
    assert.doesNotMatch(page, /rtsps?:\/\//i);
    assert.doesNotMatch(page, /\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/);
    assert.doesNotMatch(page, /(password|passwd|token)\s*[=:]/i);
    assert.doesNotMatch(page, /\b0[.,]\d{2}\b/);
  });

  it("names the real UI controls it tells the operator to press", () => {
    const labels = [
      "Họ và Tên Nhân Viên",
      "Mã Số Nhân Viên (Employee ID)",
      "Bật Camera",
      "Tải Tệp Lên",
      "Lưu &amp; Kích Hoạt Nhận Diện Cho Nhân Viên",
      "Đăng Ký Khuôn Mặt Từ Camera Cổng (Theo Từng Camera)",
      "Chụp &amp; Đăng Ký",
      "Đang chụp...",
      "Kết quả lần chụp vừa rồi",
      "Đăng Ký Camera",
      "Chọn camera này",
      "Chưa đăng ký",
      "Thiếu mẫu trên camera…",
      "Xóa mẫu này",
    ];
    for (const label of labels) {
      assert.ok(page.includes(label), `guide mentions "${label}"`);
      assert.ok(regPage.includes(label), `UI has "${label}"`);
    }
    for (const label of ["Đăng Ký Khuôn Mặt", "Nhật Ký Vào Ra"]) {
      assert.ok(page.includes(label), `guide mentions page "${label}"`);
      assert.ok(navbar.includes(`label: "${label}"`), `navbar has "${label}"`);
    }
  });

  it("states the same sample target as the server", () => {
    assert.ok(page.includes(`${ENROL_TARGET.min} đến ${ENROL_TARGET.max}`));
    assert.ok(page.includes(`Đã đạt mức tối thiểu ${ENROL_TARGET.min} mẫu`));
    assert.ok(regPage.includes("Đã đạt mức tối thiểu"));
  });

  it("lists every reject reason the operator can see", () => {
    for (const text of [
      "Không thấy khuôn mặt nào trong khung hình",
      "Khuôn mặt quá nhỏ hoặc quá mờ so với ngưỡng chất lượng",
      "Khuôn mặt không nhìn thẳng vào camera",
      "Khung này gần giống hệt một mẫu đã có của camera này",
      "Ảnh này đã được đăng ký làm mẫu cho nhân viên này",
      "Không lấy được khung hình từ camera",
    ]) {
      assert.ok(page.includes(text), `guide lists "${text}"`);
      assert.ok(regPage.includes(text), `UI has "${text}"`);
    }
  });

  it("describes the wait between frames as a rest, never a period", () => {
    assert.doesNotMatch(page, /chu kỳ|tần suất|quét mỗi \d/i);
  });

  it("is linked from the registration page, in the camera enrolment panel", () => {
    const links = regPage.match(/href=\{ENROL_GUIDE_PATH\}/g) || [];
    assert.equal(links.length, 1);
    assert.match(regPage, /id="link-enrol-guide"/);
  });
});
