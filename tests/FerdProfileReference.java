// Test-only JDK source launcher. All inputs are generated controls or pinned
// publisher artefacts. Each directory is independent, including its code list.
import java.nio.file.Files;
import java.nio.file.Path;
import javax.xml.XMLConstants;
import javax.xml.transform.*;
import javax.xml.transform.stream.*;
import javax.xml.validation.SchemaFactory;
import org.xml.sax.SAXParseException;

class FerdProfileReference {
    private static StreamSource source(Path p) {
        return new StreamSource(p.toFile());
    }

    private static void run(Path dir, TransformerFactory factory) throws Exception {
        var schemaFactory = SchemaFactory.newDefaultInstance();
        schemaFactory.setProperty(XMLConstants.ACCESS_EXTERNAL_DTD, "");
        schemaFactory.setProperty(XMLConstants.ACCESS_EXTERNAL_SCHEMA, "file");
        var schema = schemaFactory.newSchema(dir.resolve(Files.readString(dir.resolve("entry"))).toFile());
        var style = dir.resolve("rules.xsl");
        if (Files.exists(dir.resolve("rules.sch"))) {
            // These flat ISO Schematrons have no abstract patterns or includes.
            // Use the ISO skeleton, not the viewer compiler or its SEF.
            var compile = factory.newTransformer(source(dir.resolve("iso.xsl")));
            compile.transform(source(dir.resolve("rules.sch")), new StreamResult(style.toFile()));
            // Two 2.2 EXTENDED expressions call xs:decimal without declaring
            // xs. Bind only the missing prefix on the generated stylesheet.
            if (dir.getFileName().toString().equals("EXTENDED-2.2")) {
                var generated = Files.readString(style);
                if (!generated.contains("<xsl:stylesheet "))
                    throw new IllegalStateException("Unexpected ISO skeleton output");
                Files.writeString(style, generated.replaceFirst("<xsl:stylesheet ",
                    "<xsl:stylesheet xmlns:xs=\"http://www.w3.org/2001/XMLSchema\" "));
            }
        }
        var rules = factory.newTemplates(source(style));
        try (var files = Files.list(dir.resolve("inputs"))) {
            for (var input : files.sorted().toList()) {
                var out = dir.resolve("output").resolve(input.getFileName());
                try {
                    schema.newValidator().validate(source(input));
                } catch (SAXParseException e) {
                    // Parse errors and internal failures are never schema verdicts.
                    if (!e.getMessage().startsWith("cvc-")) throw e;
                    Files.writeString(out, "XSD");
                    continue;
                }
                rules.newTransformer().transform(source(input), new StreamResult(out.toFile()));
            }
        }
    }

    public static void main(String[] args) throws Exception {
        var factory = TransformerFactory.newInstance("net.sf.saxon.TransformerFactoryImpl",
            FerdProfileReference.class.getClassLoader());
        factory.setFeature(XMLConstants.FEATURE_SECURE_PROCESSING, true);
        factory.setAttribute(XMLConstants.ACCESS_EXTERNAL_STYLESHEET, "file");
        for (String folder : args) {
            System.err.println("Checking " + Path.of(folder).getFileName());
            run(Path.of(folder), factory);
        }
    }
}
