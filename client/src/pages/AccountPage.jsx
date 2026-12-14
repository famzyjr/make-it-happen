import { LogOut } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { PageContainer, PageHeader } from "../components/ui/Page";
import { Button, Card } from "../components/ui/Primitives";
import { useAuth } from "../context/AuthContext";

export default function AccountPage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  function signOut() {
    void logout();
    navigate("/login", { replace: true });
  }

  return (
    <PageContainer width="narrow">
      <PageHeader title="Account" />
      <Card className="p-5 sm:p-6">
        <dl className="grid gap-4 wrap-anywhere">
          {user?.name && <div><dt className="ui-label">Name</dt><dd>{user.name}</dd></div>}
          {user?.email && <div><dt className="ui-label">Email address</dt><dd>{user.email}</dd></div>}
        </dl>
        <div className="mt-6 border-t border-line pt-4">
          <Button variant="secondary" onClick={signOut}>
            <LogOut size={18} aria-hidden="true" /> Sign out
          </Button>
        </div>
      </Card>
    </PageContainer>
  );
}
