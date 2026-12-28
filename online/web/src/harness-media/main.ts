// A page to look at the chat media parts on their own (vite dev only; not part of the build).
import { mount } from "svelte";
import "../app.css";
import { setLang } from "../lib/i18n.svelte";
import Harness from "./Harness.svelte";

setLang(new URLSearchParams(location.search).get("lang") === "en" ? "en" : "de");
mount(Harness, { target: document.getElementById("app")! });
