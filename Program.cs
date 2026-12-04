using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Identity;
using Microsoft.Data.SqlClient;
using System.Data;
using System.Security.Claims;
using System.Net.Mail;

var builder = WebApplication.CreateBuilder();
builder.WebHost.ConfigureKestrel(o => o.Limits.MaxRequestBodySize = 11 * 1024 * 1024);
builder.Services.AddAuthentication("gp").AddCookie("gp", o => {
    o.Cookie.Name = "__Host-gp"; o.Cookie.Path = "/"; o.Cookie.HttpOnly = true;
    o.Cookie.SecurePolicy = CookieSecurePolicy.Always; o.Cookie.SameSite = SameSiteMode.Strict;
    o.ExpireTimeSpan = TimeSpan.FromHours(4); o.SlidingExpiration = false;
    o.Events.OnRedirectToLogin = c => { c.Response.StatusCode = 401; return Task.CompletedTask; };
    o.Events.OnRedirectToAccessDenied = c => { c.Response.StatusCode = 403; return Task.CompletedTask; };
});
builder.Services.AddAuthorization();
var hasher = new PasswordHasher<string>();
SqlConnection Connect() => new(builder.Configuration.GetConnectionString("GestaoProjetos") ?? throw new InvalidOperationException("Configure ConnectionStrings__GestaoProjetos."));
async Task<List<Dictionary<string,object?>>> Query(string sql, params (string,object?)[] values) {
    await using var cn = Connect(); await cn.OpenAsync(); await using var cmd = new SqlCommand(sql,cn);
    foreach(var (key,value) in values) {
        if(key == "@file") cmd.Parameters.Add(key,SqlDbType.VarBinary,-1).Value = value ?? DBNull.Value;
        else cmd.Parameters.AddWithValue(key,value ?? DBNull.Value);
    }
    await using var r = await cmd.ExecuteReaderAsync(); var rows = new List<Dictionary<string,object?>>();
    while(await r.ReadAsync()) { var row = new Dictionary<string,object?>(); for(int i=0;i<r.FieldCount;i++) row[r.GetName(i)] = r.IsDBNull(i)?null:r.GetValue(i); rows.Add(row); } return rows;
}
static bool Text(string? s,int max) => !string.IsNullOrWhiteSpace(s) && s.Trim().Length <= max;
static bool Email(string? s) => Text(s,254) && MailAddress.TryCreate(s,out var a) && a.Address == s.Trim();
static bool Password(string? s) => s is {Length: >=12 and <=256};
if(args.FirstOrDefault()=="bootstrap-admin") {
    if(args.Length!=3 || !Text(args[1],160) || !Email(args[2]) || Console.IsInputRedirected) throw new ArgumentException("Uso em terminal interativo: bootstrap-admin Nome Email");
    Console.Write("Senha inicial (12 a 256 caracteres): "); var buf = new System.Text.StringBuilder();
    while(true) { var k = Console.ReadKey(true); if(k.Key==ConsoleKey.Enter) break; if(k.Key==ConsoleKey.Backspace){if(buf.Length>0)buf.Length--;} else if(!char.IsControl(k.KeyChar))buf.Append(k.KeyChar); } Console.WriteLine();
    var senha=buf.ToString(); if(!Password(senha)) throw new ArgumentException("Comprimento inválido.");
    var result=await Query("INSERT dbo.Usuarios(nome,email,senhaHash,perfil) OUTPUT inserted.id SELECT @n,@e,@h,'Administrador' WHERE NOT EXISTS(SELECT 1 FROM dbo.Usuarios WITH(UPDLOCK,HOLDLOCK) WHERE perfil='Administrador')",("@n",args[1].Trim()),("@e",args[2].Trim()),("@h",hasher.HashPassword("",senha)));
    Console.WriteLine(result.Count==1?"Administrador criado.":"Administrador já existe; nenhuma alteração."); return;
}
var app=builder.Build(); app.UseHttpsRedirection(); app.UseDefaultFiles(); app.UseStaticFiles();
app.Use(async (c,next)=>{
    if(c.Request.Path.StartsWithSegments("/api")) {
        c.Response.Headers.CacheControl="no-store";
        if(!c.Request.IsHttps){c.Response.StatusCode=400;return;}
        if(!HttpMethods.IsGet(c.Request.Method) && c.Request.Headers["X-Requested-With"].ToString()!="XMLHttpRequest"){c.Response.StatusCode=403;return;}
    }
    try {await next();} catch(SqlException e) when(e.Number is 2601 or 2627 or 547){c.Response.StatusCode=409;} catch(InvalidDataException){c.Response.StatusCode=400;}
});
app.UseAuthentication(); app.UseAuthorization();
var api=app.MapGroup("/api").RequireAuthorization();
api.MapPost("/login",async (Login body,HttpContext c)=>{
    if(!Email(body.Email) || body.Senha is not {Length: >0 and <=256})return Results.Unauthorized();
    var row=(await Query("SELECT id,nome,perfil,setorId,senhaHash FROM dbo.Usuarios WHERE email=@e",("@e",body.Email!.Trim()))).SingleOrDefault();
    if(row==null || hasher.VerifyHashedPassword("",(string)row["senhaHash"]!,body.Senha)==PasswordVerificationResult.Failed)return Results.Unauthorized();
    var identity=new ClaimsIdentity(new[]{new Claim(ClaimTypes.NameIdentifier,$"{row["id"]}"),new Claim(ClaimTypes.Name,$"{row["nome"]}"),new Claim(ClaimTypes.Role,$"{row["perfil"]}"),new Claim("setor",$"{row["setorId"]}")},"gp");
    await c.SignInAsync("gp",new ClaimsPrincipal(identity));return Results.Ok(Me(new(identity)));
}).AllowAnonymous();
api.MapPost("/logout",async(HttpContext c)=>{await c.SignOutAsync("gp");return Results.NoContent();});
static int? Sector(ClaimsPrincipal u)=>int.TryParse(u.FindFirstValue("setor"),out var n)?n:null;
static object Me(ClaimsPrincipal u)=>new {nome=u.Identity!.Name,perfil=u.FindFirstValue(ClaimTypes.Role),setorId=Sector(u)};
static int Scope(ClaimsPrincipal u)=>u.IsInRole("Administrador")?0:Sector(u)??-1;
api.MapGet("/me",(ClaimsPrincipal u)=>Me(u));
api.MapPost("/usuarios",async(Usuario b)=>{
    if(!Text(b.Nome,160)||!Email(b.Email)||!Password(b.Senha)||b.Perfil is not ("Administrador" or "Gestor" or "Colaborador")||(b.Perfil!="Administrador" && b.SetorId is not >0))return Results.BadRequest();
    return Results.Json((await Query("INSERT dbo.Usuarios(nome,email,senhaHash,perfil,setorId) OUTPUT inserted.id VALUES(@n,@e,@h,@p,@s)",("@n",b.Nome!.Trim()),("@e",b.Email!.Trim()),("@h",hasher.HashPassword("",b.Senha!)),("@p",b.Perfil),("@s",b.SetorId))).Single(),statusCode:201);
}).RequireAuthorization(p=>p.RequireRole("Administrador"));
const string subs=" FROM dbo.Subgrupos s JOIN dbo.Grupos g ON g.id=s.grupoId";
foreach(var (path,select,insert) in new[]{
    ("setores","SELECT id,nome FROM dbo.Setores WHERE @scope=0 OR id=@scope","INSERT dbo.Setores(nome) OUTPUT inserted.id SELECT @n WHERE @scope=0"),
    ("grupos","SELECT id,nome,setorId FROM dbo.Grupos WHERE @scope=0 OR setorId=@scope","INSERT dbo.Grupos(nome,setorId) OUTPUT inserted.id SELECT @n,id FROM dbo.Setores WHERE id=@parent AND (@scope=0 OR id=@scope)"),
    ("subgrupos","SELECT s.id,s.nome,s.grupoId"+subs+" WHERE @scope=0 OR g.setorId=@scope","INSERT dbo.Subgrupos(nome,grupoId) OUTPUT inserted.id SELECT @n,id FROM dbo.Grupos WHERE id=@parent AND (@scope=0 OR setorId=@scope)")}) {
    api.MapGet("/"+path,async(ClaimsPrincipal u)=>await Query(select+" ORDER BY nome,id",("@scope",Scope(u))));
    api.MapPost("/"+path,async(Nivel b,ClaimsPrincipal u)=>{
        int? parent=path=="grupos"?b.SetorId:b.GrupoId;
        if(!Text(b.Nome,160)||(path!="setores" && parent is not >0))return Results.BadRequest();
        var rows=await Query(insert,("@n",b.Nome!.Trim()),("@parent",parent),("@scope",Scope(u)));return rows.Count==0?Results.NotFound():Results.Json(rows[0],statusCode:201);
    }).RequireAuthorization(p=>p.RequireRole(path=="setores"?new[]{"Administrador"}:new[]{"Administrador","Gestor"}));
}
const string docs=" FROM dbo.Documentos d JOIN dbo.Subgrupos s ON s.id=d.subgrupoId JOIN dbo.Grupos g ON g.id=s.grupoId WHERE (@scope=0 OR g.setorId=@scope)";
api.MapGet("/documentos",async(string? q,bool? arquivados,ClaimsPrincipal u)=> q is {Length:>240}?Results.BadRequest():Results.Ok(await Query("SELECT d.id,d.titulo,d.subgrupoId,d.arquivado"+docs+" AND d.arquivado=@a AND (@q='' OR CHARINDEX(@q,d.titulo)>0) ORDER BY d.titulo,d.id",("@scope",Scope(u)),("@q",q??""),("@a",arquivados??false))));
api.MapGet("/documentos/{id:int}/download",async(int id,HttpContext c)=>{
    var row=(await Query("SELECT d.nomeArquivo,d.arquivo"+docs+" AND d.id=@id",("@id",id),("@scope",Scope(c.User)))).SingleOrDefault(); c.Response.Headers.XContentTypeOptions="nosniff";
    return row==null?Results.NotFound():Results.File((byte[])row["arquivo"]!,"application/octet-stream",(string)row["nomeArquivo"]!);
});
var edit=api.MapGroup("/documentos").RequireAuthorization(p=>p.RequireRole("Administrador","Gestor"));
foreach(var (path,value) in new[]{("arquivar",true),("restaurar",false)}) edit.MapPost("/{id:int}/"+path,async(int id,ClaimsPrincipal u)=>(await Query("UPDATE d SET arquivado=@a OUTPUT inserted.id"+docs+" AND d.id=@id",("@scope",Scope(u)),("@a",value),("@id",id))).Count==0?Results.NotFound():Results.NoContent());
const string destination="SELECT s.id"+subs+" WHERE s.id=@sub AND (@scope=0 OR g.setorId=@scope)";
async Task<IResult> Save(HttpContext c,int? id){
    if(!c.Request.HasFormContentType || !c.Request.ContentType!.StartsWith("multipart/form-data",StringComparison.OrdinalIgnoreCase))return Results.StatusCode(415);
    var form=await c.Request.ReadFormAsync();var title=form["titulo"].ToString().Trim();var file=form.Files.GetFile("arquivo");
    if(!Text(title,240)||!int.TryParse(form["subgrupoId"],out var sub)||sub<=0||(id==null && file==null)||file?.Length is 0 or >10485760)return Results.BadRequest();
    string? name=null;byte[]? data=null;
    if(file!=null){name=Path.GetFileName(file.FileName.Replace('\\','/'));if(!Text(name,255)||name.Any(char.IsControl))return Results.BadRequest();using var buffer=new MemoryStream();await file.CopyToAsync(buffer,c.RequestAborted);data=buffer.ToArray();}
    var sql=id==null?"INSERT dbo.Documentos(titulo,subgrupoId,nomeArquivo,arquivo) OUTPUT inserted.id SELECT @t,@sub,@n,@file WHERE EXISTS("+destination+")":"UPDATE d SET titulo=@t,subgrupoId=@sub,nomeArquivo=COALESCE(@n,d.nomeArquivo),arquivo=COALESCE(@file,d.arquivo) OUTPUT inserted.id"+docs+" AND d.id=@id AND EXISTS("+destination+")";
    var rows=await Query(sql,("@t",title),("@sub",sub),("@n",name),("@file",data),("@id",id),("@scope",Scope(c.User)));
    return rows.Count==0?Results.NotFound():Results.Json(rows[0],statusCode:id==null?201:200);
}
edit.MapPost("",(Delegate)((HttpContext c)=>Save(c,null)));edit.MapPut("/{id:int}",(int id,HttpContext c)=>Save(c,id));
app.Run();
record Login(string? Email,string? Senha);
record Usuario(string? Nome,string? Email,string? Senha,string? Perfil,int? SetorId);
record Nivel(string? Nome,int? SetorId,int? GrupoId);
