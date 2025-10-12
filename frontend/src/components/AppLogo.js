import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import logoUrl from "../assets/logo.svg";
import "./AppLogo.css";
const AppLogo = ({ size = 56, withTitle = true }) => {
    return (_jsxs("div", { className: "app-logo", style: { width: size }, children: [_jsx("img", { src: logoUrl, alt: "\u041B\u043E\u0433\u043E\u0442\u0438\u043F \u041C\u0456\u0439 \u0440\u043E\u0437\u043A\u043B\u0430\u0434", style: { width: size, height: size } }), withTitle && _jsx("span", { className: "app-logo__title", children: "\u041C\u0456\u0439 \u0440\u043E\u0437\u043A\u043B\u0430\u0434" })] }));
};
export default AppLogo;
