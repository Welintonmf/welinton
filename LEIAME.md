# Atualização automática dos seguidores (a cada 6 horas)

## Publicar
1. Crie um repositório público no GitHub e envie todo o conteúdo desta pasta, inclusive `.github`.
2. Settings > Pages > Source: **GitHub Actions**.
3. Settings > Secrets and variables > Actions: cadastre as chaves abaixo. Nunca as coloque nos arquivos.
4. Actions > Sincronizar e publicar > Run workflow.

## Chaves
- **YOUTUBE_API_KEY**: Google Cloud, ative "YouTube Data API v3" e crie uma chave. O YouTube arredonda o número de inscritos.
- **IG_PRO_TOKEN** (@welintonpro) e **IG_LIVE_TOKEN** (@welintonofc): contas profissionais; em developers.facebook.com, crie um app com "Instagram API with Instagram Login" e gere o token de cada conta. **Vale 60 dias: gere outro e atualize antes de vencer.**
- **TT_CLIENT_KEY, TT_CLIENT_SECRET, TT_REFRESH_TOKEN**: app em developers.tiktok.com com escopo `user.info.stats`, aprovado pelo TikTok. O refresh token exige uma autorização OAuth inicial, que este pacote ainda não faz.

## Bom saber
- Sem chave, a plataforma é ignorada. Com erro, o último número válido é mantido.
- O total soma só as contas com número.
- Se o GitHub pausar o agendamento, reative na aba Actions.
