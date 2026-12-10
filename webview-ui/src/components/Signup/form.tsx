import { ErrorMessage, Field, Formik, type FormikHelpers } from "formik";
import React, { useEffect, useRef, useState } from "react";
import { Form as BSForm, Col, Row } from "react-bootstrap";
import LoadingSpinner from "@valkyr/component-library/LoadingSpinner";
import { FaCheckCircle } from "react-icons/fa";
import { FiUserCheck } from "react-icons/fi";
import { Link } from "react-router-dom";
import * as Yup from "yup";

import { useAddPrincipalMutation } from "../../redux/services/PrincipalService";

import { getValkyraiHost } from "@thorapi/utils/valkyraiHost";
import { vscode } from "@thorapi/utils/vscode";
import {
  credentialOrigin,
  getCredentialRevision,
} from "@shared/CredentialOrigin";
import CoolButton from "@valkyr/component-library/CoolButton";
import "./index.css";
import { loginThroughExtensionHost } from "../account/extensionLogin";
import {
  PASSWORD_POLICY_DESCRIPTION,
  buildPasswordValidation,
} from "../../utils/passwordPolicy";

const validationSchema = Yup.object().shape({
  firstName: Yup.string()
    .min(2, "First Name must be minimum 2 characters")
    .max(100, "Name must not be more than 100 characters")
    .required("First Name is required"),
  lastName: Yup.string()
    .min(2, "Last name must be minimum 2 characters")
    .max(100, "Name must not be more than 100 characters")
    .required("Last Name is required"),
  username: Yup.string()
    .min(5, "User Name must be minimum 5 characters")
    .max(20, "User Name must not be more than 20 characters")
    .required("User Name is required"),
  email: Yup.string()
    .email("Please enter a valid email address")
    .required("A valid email address is required"),
  acceptedTos: Yup.boolean()
    .required("The terms of service must be accepted to continue.")
    .oneOf([true], "The terms of service must be accepted to continue."),
  password: buildPasswordValidation(),
});

const initialValues = {
  firstName: "",
  lastName: "",
  username: "",
  email: "",
  password: "",
  acceptedTos: false,
};

type SignupValues = typeof initialValues;
type SignupPhase =
  | "form"
  | "signing-in"
  | "signed-in"
  | "sign-in-required"
  | "backend-changed";
type SignupFormProps = {
  onSignIn?: (credentials: {
    username: string;
    password: string;
  }) => Promise<void>;
};

const signupResultMessages = {
  "signed-in": "Your account was created and you’re signed in.",
  "backend-changed":
    "Your account was created. Sign in at the backend where you registered.",
  "sign-in-required":
    "Your account was created, but automatic sign-in didn’t complete. Sign in with the credentials you just created.",
};

const signupFailureMessage = (error: unknown): string => {
  const response = error as
    | { status?: unknown; originalStatus?: unknown }
    | undefined;
  const status = response?.originalStatus ?? response?.status;
  if (status === 409)
    return "That username or email is already in use. Try a different one or sign in.";
  if (status === 400)
    return "The backend did not accept the signup details. Check your entries and try again.";
  return "ValorIDE could not create your account. Check the selected backend and try again.";
};

const Form: React.FC<SignupFormProps> = ({ onSignIn }) => {
  const [addPrincipal, { reset: resetRegistration }] =
    useAddPrincipalMutation();
  const [phase, setPhase] = useState<SignupPhase>("form");
  const pending = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const handleSubmit = async (
    values: SignupValues,
    { setStatus }: FormikHelpers<SignupValues>,
  ) => {
    if (pending.current || phase !== "form") return;
    pending.current = true;
    setStatus(undefined);
    const destination = getValkyraiHost();
    const revision = getCredentialRevision();

    try {
      try {
        credentialOrigin(destination);
        await addPrincipal(values).unwrap();
      } catch (error) {
        if (mounted.current) setStatus(signupFailureMessage(error));
        return;
      }

      if (!mounted.current) return;
      // Registration is complete; do not persist registration payload credentials.
      resetRegistration();
      if (
        destination !== getValkyraiHost() ||
        revision !== getCredentialRevision()
      ) {
        setPhase("backend-changed");
        return;
      }

      setPhase("signing-in");
      const credentials = {
        username: values.username,
        password: values.password,
      };
      try {
        if (onSignIn) {
          await onSignIn(credentials);
        } else if (vscode.isAvailable()) {
          await loginThroughExtensionHost(credentials);
        } else {
          setPhase("sign-in-required");
          return;
        }
        if (mounted.current) setPhase("signed-in");
      } catch {
        if (mounted.current) setPhase("sign-in-required");
      }
    } finally {
      pending.current = false;
    }
  };

  return (
    <div>
      {phase === "signing-in" && (
        <LoadingSpinner
          size="sm"
          label="Account created. Signing you in…"
          role="status"
        />
      )}
      {phase !== "form" && phase !== "signing-in" && (
        <div role={phase === "signed-in" ? "status" : "alert"}>
          <p>{signupResultMessages[phase]}</p>
          {!onSignIn && phase !== "signed-in" && (
            <Link to="/login">Sign in</Link>
          )}
        </div>
      )}
      {phase === "form" && (
        <Formik
          validateOnBlur={true}
          initialValues={initialValues}
          validationSchema={validationSchema}
          onSubmit={handleSubmit}
          enableReinitialize={true}
        >
          {({
            isSubmitting,
            errors,
            setFieldValue,
            touched,
            setFieldTouched,
            handleSubmit,
            isValid,
            status,
          }) => {
            return (
              <form onSubmit={handleSubmit} className="form">
                {status && <p role="alert">{status}</p>}
                <Row>
                  <Col md={12}>
                    <label htmlFor="firstName" className="nice-form-control">
                      <b>
                        First Name:
                        {touched.firstName && !errors.firstName && (
                          <span className="okCheck">
                            <FaCheckCircle /> looks good!
                          </span>
                        )}
                      </b>
                      <Field
                        id="firstName"
                        name="firstName"
                        autoComplete="given-name"
                        type="text"
                        className={
                          errors.firstName
                            ? "form-control field-error"
                            : "nice-form-control form-control"
                        }
                      />
                      <ErrorMessage
                        className="error"
                        name="firstName"
                        component="span"
                      />
                    </label>
                  </Col>
                </Row>
                <Row>
                  <Col md={12}>
                    <label htmlFor="lastName" className="nice-form-control">
                      <b>
                        Last Name:
                        {touched.lastName && !errors.lastName && (
                          <span className="okCheck">
                            <FaCheckCircle /> looks good!
                          </span>
                        )}
                      </b>
                      <Field
                        id="lastName"
                        name="lastName"
                        autoComplete="family-name"
                        type="text"
                        className={
                          errors.lastName
                            ? "form-control field-error"
                            : "form-control"
                        }
                      />
                      <ErrorMessage
                        className="error"
                        name="lastName"
                        component="div"
                      />
                    </label>
                  </Col>
                </Row>
                <Row>
                  <Col md={12}>
                    <label htmlFor="username" className="nice-form-control">
                      <b>
                        User Name:
                        {touched.username && !errors.username && (
                          <span className="okCheck">
                            <FaCheckCircle /> looks good!
                          </span>
                        )}
                      </b>
                      <Field
                        id="username"
                        name="username"
                        autoComplete="username"
                        type="text"
                        className={
                          errors.username
                            ? "form-control field-error"
                            : "form-control"
                        }
                      />
                      <ErrorMessage
                        className="error"
                        name="username"
                        component="div"
                      />
                    </label>
                  </Col>
                </Row>
                <Row>
                  <Col md={12}>
                    <label htmlFor="email" className="nice-form-control">
                      <b>
                        Email:
                        {touched.email && !errors.email && (
                          <span className="okCheck">
                            <FaCheckCircle /> looks good!
                          </span>
                        )}
                      </b>
                      <Field
                        id="email"
                        name="email"
                        type="email"
                        autoComplete="email"
                        className={
                          errors.email
                            ? "form-control field-error"
                            : "form-control"
                        }
                      />
                      <ErrorMessage
                        className="error"
                        name="email"
                        component="div"
                      />
                    </label>
                  </Col>
                </Row>
                <Row>
                  <Col md={12}>
                    <label htmlFor="password" className="nice-form-control">
                      <b>
                        Password:
                        {touched.password && !errors.password && (
                          <span className="okCheck">
                            <FaCheckCircle /> looks good!
                          </span>
                        )}
                      </b>
                      <Field
                        id="password"
                        name="password"
                        type="password"
                        autoComplete="new-password"
                        className={
                          errors.password
                            ? "form-control field-error"
                            : "form-control"
                        }
                      />
                      <div className="form-text signup-password-policy">
                        {PASSWORD_POLICY_DESCRIPTION}
                      </div>
                      <ErrorMessage
                        className="error"
                        name="password"
                        component="div"
                      />
                    </label>
                  </Col>
                </Row>
                <Row>
                  <Col md={12}>
                    <label htmlFor="acceptedTos" className="nice-form-control">
                      {touched.acceptedTos && !errors.acceptedTos && (
                        <span className="okCheck">
                          <FaCheckCircle /> <b>thank you!</b>
                        </span>
                      )}
                      I have read and agree to the
                      <b>
                        <a
                          className="nav-link"
                          href="https://valkyrlabs.com/v1/docs/Legal/tos"
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          &nbsp;Terms of Service (Click here to read TOS)
                        </a>
                      </b>
                      <h1>
                        <BSForm.Check
                          required
                          id="acceptedTos"
                          name="acceptedTos"
                          onChange={(e) => {
                            setFieldTouched("acceptedTos", true);
                            setFieldValue("acceptedTos", e.target.checked);
                          }}
                          isInvalid={!!errors.acceptedTos}
                          className={
                            errors.acceptedTos ? "errorCheck" : "okCheck"
                          }
                        />
                      </h1>
                      <ErrorMessage
                        className="error"
                        name="acceptedTos"
                        component="div"
                      />{" "}
                    </label>
                  </Col>
                </Row>
                <br />
                <br />
                <Row>
                  <Col>
                    <CoolButton
                      variant={
                        touched && isValid
                          ? isSubmitting
                            ? "disabled"
                            : "success"
                          : "warning"
                      }
                      disabled={isSubmitting}
                      type="submit"
                    >
                      {isSubmitting ? (
                        "Registering…"
                      ) : (
                        <>
                          <FiUserCheck aria-hidden="true" size={16} /> Register
                          Account
                        </>
                      )}
                    </CoolButton>
                  </Col>
                </Row>
                {isSubmitting && (
                  <LoadingSpinner
                    size="sm"
                    label="Creating your account…"
                    role="status"
                  />
                )}
              </form>
            );
          }}
        </Formik>
      )}
    </div>
  );
};

export default Form;
