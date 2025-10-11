import logoUrl from "../assets/logo.svg";
import "./AppLogo.css";

type AppLogoProps = {
  size?: number;
  withTitle?: boolean;
};

const AppLogo = ({ size = 56, withTitle = true }: AppLogoProps) => {
  return (
    <div className="app-logo" style={{ width: size }}>
      <img src={logoUrl} alt="Логотип Мій розклад" style={{ width: size, height: size }} />
      {withTitle && <span className="app-logo__title">Мій розклад</span>}
    </div>
  );
};

export default AppLogo;
