import Link from "next/link";
import styles from "../../page.module.css";
import account from "../../account.module.css";
export default function SuiteNotFound() {
  return (
    <main className={styles.page}>
      <Link href="/" className={account.backLink}>
        ← Run your own test
      </Link>
      <h1 className={styles.title}>Suite not found</h1>
      <p className={styles.subtitle}>There is no saved suite at this link. Check that the whole link was copied.</p>
    </main>
  );
}
