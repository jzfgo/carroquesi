import { getPrivacyContact, PRIVACY_PATH } from '../lib/privacyContact'
import './AboutBody.css'
import { SheetBackButton } from './PurchaseSheetParts'

interface Props {
  onBack: () => void
}

function ExternalLink({ href, children }: { href: string; children: string }) {
  return (
    <a
      className="about__link"
      href={href}
      target="_blank"
      rel="noopener noreferrer"
    >
      {children}
    </a>
  )
}

export function AboutBody({ onBack }: Props) {
  return (
    <>
      <SheetBackButton label="Ajustes" onClick={onBack} />
      <div className="about modal-sheet__body">
        <h2 className="about__title">CarroQueSí</h2>
        <p className="about__text">La lista de la compra que se comparte.</p>
        <p className="about__version">v{__APP_VERSION__}</p>
        {getPrivacyContact() && (
          <p className="about__text">
            <ExternalLink href={PRIVACY_PATH}>
              Política de privacidad
            </ExternalLink>
          </p>
        )}
        <h3 className="settings-sheet__eyebrow">Datos de productos</h3>
        <p className="about__text">
          Datos de productos de{' '}
          <ExternalLink href="https://openfoodfacts.org">
            Open Food Facts
          </ExternalLink>
          .
        </p>
        <p className="about__text">
          La base de datos se publica bajo la licencia{' '}
          <ExternalLink href="https://opendatacommons.org/licenses/odbl/1-0/">
            ODbL
          </ExternalLink>{' '}
          y sus contenidos, bajo la{' '}
          <ExternalLink href="https://opendatacommons.org/licenses/dbcl/1-0/">
            DbCL
          </ExternalLink>
          .
        </p>
      </div>
    </>
  )
}
