import { Link } from "react-router-dom";

export function BrandMark() {
  return (
    <img
      className="ui-brand-mark"
      src={`${import.meta.env.BASE_URL}favicon.svg`}
      alt=""
      width={36}
      height={36}
    />
  );
}

export default function Brand({ to = "/" }) {
  return (
    <Link className="ui-brand" to={to}>
      <BrandMark />
      <span>Make It Happen</span>
    </Link>
  );
}
