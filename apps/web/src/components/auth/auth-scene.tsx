/** Fundo das telas de acesso (login e primeiro acesso): mesh de glows + grade + grão, em CSS puro. */
export function AuthScene() {
  return (
    <div className="auth-scene" aria-hidden="true">
      <span className="auth-blob auth-blob-1" />
      <span className="auth-blob auth-blob-2" />
      <span className="auth-blob auth-blob-3" />
    </div>
  );
}
