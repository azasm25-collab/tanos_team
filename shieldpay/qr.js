import { QRCode, QRErrorCorrectLevel } from "./qr-vendor.js";

export function renderQr(container, value) {
    const qr = new QRCode(-1, QRErrorCorrectLevel.M);
    const utf8 = new TextEncoder().encode(value);
    qr.addData(String.fromCharCode(...utf8));
    qr.make();

    const margin = 4;
    const scale = 8;
    const modules = qr.getModuleCount();
    const size = (modules + margin * 2) * scale;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    canvas.style.width = "100%";
    canvas.style.height = "auto";
    canvas.style.display = "block";
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", "QR code for the payment link");

    const context = canvas.getContext("2d");
    context.fillStyle = "white";
    context.fillRect(0, 0, size, size);
    context.fillStyle = "black";
    for (let row = 0; row < modules; row++) {
        for (let column = 0; column < modules; column++) {
            if (qr.isDark(row, column)) {
                context.fillRect((column + margin) * scale, (row + margin) * scale, scale, scale);
            }
        }
    }
    container.replaceChildren(canvas);
}
