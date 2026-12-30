//! Le bac à sable : le code écrit par une IA tourne ici, dans un petit moteur JavaScript fermé.
//!
//! Il n'a ni réseau, ni fichiers, ni horloge longue, ni mémoire sans fin. La seule porte vers l'arbre est
//! `codemode.request`, et c'est le serveur, de l'autre côté, qui décide de ce qui est permis.

use std::cell::RefCell;
use std::rc::Rc;
use std::sync::mpsc;
use std::time::{Duration, Instant};

use rquickjs::function::Func;
use rquickjs::{CatchResultExt, Context, Ctx, Function, Object, Promise, Runtime, Value as Js};
use serde_json::Value;
use tokio::sync::mpsc::UnboundedSender;

pub const DUREE: Duration = Duration::from_secs(20);
const MEMOIRE: usize = 48 * 1024 * 1024;
const PILE: usize = 512 * 1024;
const DEMANDES: usize = 600;
const JOURNAL: usize = 200;

/// Ce que le code demande au serveur, et par où lui répondre.
pub struct Demande {
    pub options: Value,
    pub reponse: mpsc::Sender<Result<Value, Refus>>,
}

#[derive(Debug, Clone)]
pub struct Refus {
    pub statut: u16,
    pub message: String,
}

#[derive(Debug, Default)]
pub struct Resultat {
    /// Ce que le code a rendu, en JSON. Rien s'il n'a rien rendu.
    pub valeur: Option<String>,
    pub journal: Vec<String>,
    pub erreur: Option<String>,
}

/// Ce que le code voit : `codemode.spec()`, `codemode.request()` quand c'est permis, et `console`.
const PRELUDE: &str = r#"(spec, demander, noter) => {
    const { parse, stringify } = JSON;
    const dire = (x) => typeof x === 'string' ? x : x instanceof Error ? String(x) : stringify(x) ?? String(x);
    const note = (...a) => { noter(a.map(dire).join(' ')); };
    globalThis.console = Object.freeze({ log: note, info: note, warn: note, error: note, debug: note });
    const codemode = { spec: async () => parse(spec) };
    if (demander) codemode.request = async (options) => {
        const r = parse(demander(stringify(options ?? {}) ?? '{}'));
        if (r.erreur) throw Object.assign(new Error(r.erreur.message), { status: r.erreur.statut });
        return r.ok;
    };
    Object.defineProperty(globalThis, 'codemode', { value: Object.freeze(codemode) });
}"#;

/// Lance le code et attend sa fin. À appeler hors de la boucle principale : c'est du calcul.
pub fn lancer(code: &str, spec: &str, demandes: Option<UnboundedSender<Demande>>) -> Resultat {
    let journal = Rc::new(RefCell::new(Vec::new()));
    let fin = Instant::now() + DUREE;
    let (valeur, erreur) = match jouer(code, spec, demandes, &journal, fin) {
        Ok(v) => (v, None),
        Err(_) if Instant::now() >= fin => (None, Some(format!("Trop long : le code a été arrêté après {} secondes. Rien n’a été gardé.", DUREE.as_secs()))),
        Err(m) => (None, Some(m)),
    };
    let journal = journal.take();
    Resultat { valeur, journal, erreur }
}

fn jouer(code: &str, spec: &str, demandes: Option<UnboundedSender<Demande>>, journal: &Rc<RefCell<Vec<String>>>, fin: Instant) -> Result<Option<String>, String> {
    let moteur = Runtime::new().map_err(|e| e.to_string())?;
    moteur.set_memory_limit(MEMOIRE);
    moteur.set_max_stack_size(PILE);
    moteur.set_interrupt_handler(Some(Box::new(move || Instant::now() >= fin)));
    let contexte = Context::full(&moteur).map_err(|e| e.to_string())?;
    contexte.with(|ctx| {
        preparer(&ctx, spec, demandes, journal).catch(&ctx).map_err(|e| e.to_string())?;
        let rendu: Js = lire(&ctx, code)?;
        // Une fonction, comme `async () => { … }`, est appelée ; une valeur est rendue telle quelle.
        let rendu = match rendu.as_function() {
            Some(f) => f.call::<_, Js>(()).catch(&ctx).map_err(|e| e.to_string())?,
            None => rendu,
        };
        let rendu = match rendu.as_promise() {
            Some(p) => attendre(&ctx, p)?,
            None => rendu,
        };
        if rendu.is_undefined() {
            return Ok(None);
        }
        let texte = ctx.json_stringify(rendu).catch(&ctx).map_err(|e| e.to_string())?;
        texte.map(|t| t.to_string()).transpose().map_err(|e| e.to_string())
    })
}

fn attendre<'js>(ctx: &Ctx<'js>, p: &Promise<'js>) -> Result<Js<'js>, String> {
    p.finish::<Js>().catch(ctx).map_err(|e| match e {
        rquickjs::CaughtError::Error(rquickjs::Error::WouldBlock) => "Le code attend quelque chose qui n’arrivera jamais.".to_owned(),
        e => e.to_string(),
    })
}

/// `async () => …`, une expression, ou de simples instructions : les trois marchent.
fn lire<'js>(ctx: &Ctx<'js>, code: &str) -> Result<Js<'js>, String> {
    let code = code.trim().trim_end_matches(';');
    ctx.eval::<Js, _>(format!("(\n{code}\n)")).catch(ctx).or_else(|e| {
        let ecriture = matches!(&e, rquickjs::CaughtError::Exception(x) if x.get::<_, String>("name").is_ok_and(|n| n == "SyntaxError"));
        let premier = e.to_string();
        if !ecriture {
            return Err(premier);
        }
        ctx.eval::<Js, _>(format!("(async () => {{\n{code}\n}})")).catch(ctx).map_err(|_| premier)
    })
}

fn preparer<'js>(ctx: &Ctx<'js>, spec: &str, demandes: Option<UnboundedSender<Demande>>, journal: &Rc<RefCell<Vec<String>>>) -> rquickjs::Result<()> {
    let installer: Function = ctx.eval(PRELUDE)?;
    let outils = Object::new(ctx.clone())?;
    let notes = Rc::clone(journal);
    outils.set(
        "noter",
        Func::from(move |ligne: String| {
            let mut n = notes.borrow_mut();
            if n.len() < JOURNAL {
                n.push(ligne.chars().take(2000).collect());
            }
        }),
    )?;
    if let Some(envoyer) = demandes {
        let compte = RefCell::new(0_usize);
        outils.set("demander", Func::from(move |texte: String| -> String { transmettre(&envoyer, &compte, &texte) }))?;
    }
    installer.call::<_, ()>((spec, outils.get::<_, Js>("demander")?, outils.get::<_, Js>("noter")?))
}

fn transmettre(envoyer: &UnboundedSender<Demande>, compte: &RefCell<usize>, texte: &str) -> String {
    *compte.borrow_mut() += 1;
    let refus = |statut, message: &str| Err(Refus { statut, message: message.to_owned() });
    let reponse = if *compte.borrow() > DEMANDES {
        refus(429, "Trop de demandes dans un seul appel : 600 au maximum.")
    } else {
        match serde_json::from_str(texte) {
            Ok(options) => {
                let (tx, rx) = mpsc::channel();
                match envoyer.send(Demande { options, reponse: tx }) {
                    Ok(()) => rx.recv_timeout(DUREE).unwrap_or_else(|_| refus(504, "L’arbre n’a pas répondu à temps.")),
                    Err(_) => refus(500, "L’arbre ne répond plus."),
                }
            }
            Err(_) => refus(400, "La demande n’est pas lisible."),
        }
    };
    match reponse {
        Ok(v) => serde_json::json!({ "ok": v }),
        Err(r) => serde_json::json!({ "erreur": { "statut": r.statut, "message": r.message } }),
    }
    .to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn essai(code: &str) -> Resultat {
        lancer(code, r#"{"paths":{"/personnes":{}}}"#, None)
    }

    #[test]
    fn les_trois_facons_d_ecrire_marchent() {
        assert_eq!(essai("async () => 1 + 1").valeur.as_deref(), Some("2"));
        assert_eq!(essai("({ a: [1, 'é'] })").valeur.as_deref(), Some(r#"{"a":[1,"é"]}"#));
        assert_eq!(essai("const x = 3;\nreturn x * 2;").valeur.as_deref(), Some("6"));
        assert_eq!(essai("async () => Object.keys((await codemode.spec()).paths)").valeur.as_deref(), Some(r#"["/personnes"]"#));
        let r = essai("async () => { console.log('oui', { n: 1 }); }");
        assert_eq!((r.valeur, r.journal), (None, vec![r#"oui {"n":1}"#.to_owned()]));
    }

    #[test]
    fn rien_ne_sort_du_bac() {
        for code in ["fetch('https://exemple.fr')", "require('fs')", "process.env", "std.loadFile('/etc/passwd')", "os.exec(['ls'])", "async () => (await import('os')).exec(['ls'])", "async () => codemode.request({})"] {
            let r = essai(code);
            assert!(r.erreur.is_some(), "{code} : {r:?}");
        }
        assert_eq!(essai("[typeof fetch, typeof require, typeof process, typeof std, typeof os, typeof Deno, typeof WebAssembly].join()").valeur.as_deref(), Some(r#""undefined,undefined,undefined,undefined,undefined,undefined,undefined""#));
        // Le code ne peut pas remplacer les outils pour tromper la suite.
        assert!(essai("codemode.spec = () => 1; (() => { 'use strict'; codemode.spec = 1 })()").erreur.is_some());
    }

    #[test]
    fn la_memoire_et_la_pile_ont_une_limite() {
        assert!(essai("(() => { const a = []; for (;;) a.push(new Array(100000).fill(1)); })()").erreur.is_some());
        assert!(essai("(function f() { return f(); })()").erreur.is_some());
        assert!(essai("async () => new Promise(() => {})").erreur.unwrap().contains("n’arrivera jamais"));
    }
}
