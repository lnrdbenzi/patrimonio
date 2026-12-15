# Patrimonio

Proiezione di conti, spese, carta di credito e riserva, giorno per giorno.
Funziona da telefono e da computer con gli stessi dati. Costo: zero.

- **App**: pagina statica su GitHub Pages
- **Dati**: database Supabase (piano gratuito), protetti da login
- **Sveglia automatica**: GitHub tocca il database ogni 3 giorni, così il piano gratuito non lo mette in pausa

Il codice è pubblico ma **non contiene dati**: i tuoi numeri stanno solo nel database, leggibili solo con la tua password.

---

## 1. Database (Supabase, 5 minuti)

1. Vai su **supabase.com** → *Start your project* → registrati (gratis).
2. **New project**: nome `patrimonio`, scegli una password per il database (salvala, non serve all'app), regione **Central EU (Frankfurt)**, piano **Free**.
3. A progetto pronto: **SQL Editor** → *New query* → incolla tutto il file `supabase/schema.sql` → **Run**. Deve comparire *Success*.
4. **Authentication → Users → Add user → Create new user**: la tua email e una password per l'app. Spunta **Auto Confirm User**.
5. **Authentication → Sign In / Providers**: spegni **Allow new users to sign up**. Da qui in poi può entrare solo l'utente che hai creato.
6. **Settings → API Keys**: copia
   - il **Project URL** (tipo `https://abcdefgh.supabase.co`, lo trovi anche nel pulsante *Connect*)
   - la **Publishable key** (`sb_publishable_...`). Se il progetto mostra solo le vecchie chiavi, va bene la **anon public**.
   - **Mai** la *secret* o la *service_role*.

## 2. Collega l'app

Apri `config.js` e incolla i due valori tra gli apici:

```js
window.PATRIMONIO_CONFIG = {
  SUPABASE_URL: 'https://abcdefgh.supabase.co',
  SUPABASE_KEY: 'sb_publishable_...'
};
```

## 3. Pubblica (GitHub Pages, 3 minuti)

1. Su **github.com** → **New repository** → nome `patrimonio` → **Public** → *Create repository*.
2. Clicca **uploading an existing file** e trascina **tutto il contenuto** di questa cartella, compresa la cartella `.github` → *Commit changes*.
3. **Settings → Pages** → *Source*: **Deploy from a branch** → branch **main**, cartella **/ (root)** → *Save*.
4. Dopo 1-2 minuti l'app è su `https://TUO-NOME-GITHUB.github.io/patrimonio/`.
5. **Actions → keepalive → Run workflow**: se diventa verde, il database resterà sempre sveglio.

## 4. Sul telefono

Apri il link e accedi.
- **iPhone**: Condividi → *Aggiungi alla schermata Home*
- **Android**: menu ⋮ → *Installa app* (o *Aggiungi a schermata Home*)

Si apre a schermo intero come un'app vera e funziona anche offline: le modifiche fatte senza rete partono appena torna la connessione.

## 5. Porta i dati dalla vecchia versione

Nella vecchia pagina (l'artifact su Claude) premi **Esporta dati** → copia il testo.
Nella nuova app: **Altro → Importa** → incolla → *Importa*.

---

## Sicurezza dei dati

- **Versioni precedenti**: il database tiene una copia almeno ogni 10 minuti di modifiche, più una prima di ogni importazione, ripristino o conflitto. Le recuperi da **Altro → Versioni precedenti**.
- **Due dispositivi insieme**: se modifichi sul telefono mentre il computer ha modifiche non salvate, l'app non sovrascrive niente e ti chiede quale versione tenere.
- **Backup**: **Altro → Scarica backup** salva un file con tutti i dati.
- Dall'app nessuno può cancellare la riga dei dati, nemmeno tu: si può solo modificare.

## Limiti del piano gratuito

| | Limite | Uso tipico di questa app |
|---|---|---|
| Database Supabase | 500 MB | meno di 5 MB anche dopo anni |
| Pausa per inattività | dopo 7 giorni | evitata dal ping ogni 3 giorni |
| Banda GitHub Pages | 100 GB/mese | qualche MB |

## Aggiornare l'app

Sostituisci i file su GitHub (stessa procedura di caricamento). Se cambi `app.js` o `style.css`, aumenta il numero di versione in `sw.js` e nei `?v=` di `index.html`, così i telefoni scaricano tutti i file della stessa versione.
