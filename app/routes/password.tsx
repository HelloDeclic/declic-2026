import {redirect} from 'react-router';

// Old "coming soon" page from before the launch. Press articles still link
// to it (e.g. Socialize Magazine), so send visitors to the French home page.
export async function loader() {
  return redirect('/FR-CH', 301);
}

export default function Password() {
  return null;
}
